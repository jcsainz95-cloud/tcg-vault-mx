/**
 * e2e-app.ts — Arranque de la app REAL de Nest para integración/E2E, más utilidades
 * HTTP y de Stripe. Propiedad: backend.
 *
 * - Levanta el `AppModule` completo (mismos guards/pipes/filtro/raw-body que main.ts)
 *   escuchando en un puerto efímero; las suites lo golpean por HTTP real.
 * - Conecta contra Postgres REAL (PrismaService.$connect). Redis/MinIO se ejercitan
 *   en flujos dedicados (jobs / uploads) — ver *.e2e-spec.ts.
 * - Stripe: se sobreescribe SOLO la creación de PaymentIntent/refund (llamadas de red)
 *   por stubs deterministas OFFLINE. La verificación de FIRMA del webhook
 *   (`constructEvent`) se hereda REAL, y las firmas de prueba se generan con el SDK.
 *
 * Sin dependencias nuevas: el cliente HTTP usa el módulo `http` nativo (tipado por
 * @types/node), evitando añadir supertest.
 */
import * as http from 'http';
import { randomUUID } from 'crypto';
import { Injectable, INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import Stripe from 'stripe';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../../../src/app.module';
import { seedE2E } from '../../../prisma/seed-e2e';
import { E2E_USERS } from '../../../prisma/e2e-fixtures';
import { AllExceptionsFilter } from '../../../src/common/filters/all-exceptions.filter';
import { ChargeState, SpeiCapability, SpeiPaymentRead, StripeService } from '../../../src/modules/payments/stripe.service';
import { BusinessException } from '../../../src/common/business.exception';
import { ListingPriceService, LISTING_PRICE_FORMULA_VERSION_KEY, formulaVersionOf } from '../../../src/modules/pricing/listing-price.service';
import { SettingsService } from '../../../src/modules/settings/settings.service';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { applyTrustProxy } from '../../../src/trust-proxy';
import { applyBodyParsers } from '../../../src/body-parsers';

/**
 * Secreto del webhook usado para firmar/verificar en la suite.
 *
 * S-88-4: aquí decía `|| 'whsec_e2e_test_secret'` — el literal público ganaba **exactamente
 * cuando faltaba el de verdad**, que es el patrón de `P-WH-1`, en el helper del que dependen los
 * tests de dinero. Ya no hay respaldo: `setup.ts` genera uno EFÍMERO por corrida, así que la
 * ausencia aquí solo puede significar que este helper se usó fuera de la suite de integración
 * (sin `setupFilesAfterEnv`) — y eso debe explotar, no firmar con una clave commiteada.
 */
export function webhookSecret(): string {
  const secret = (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim();
  if (!secret) {
    throw new Error(
      'STRIPE_WEBHOOK_SECRET no está definido: la suite NO firma webhooks con un literal de ' +
        'respaldo (S-88-4). Corre con `test/jest-integration.config.js` (su `setup.ts` genera uno ' +
        'efímero) o expórtalo tú.',
    );
  }
  return secret;
}

/**
 * StripeService de prueba: PaymentIntent/refund OFFLINE deterministas; hereda la
 * verificación de firma REAL de `constructEvent`.
 */
@Injectable()
export class TestStripeService extends StripeService {
  public readonly createdIntents: { id: string; amountCents: number; metadata: Record<string, string> }[] = [];
  /** PaymentIntents cancelados por el barrido (B3). */
  public readonly canceledIntents: string[] = [];
  /**
   * v1.68 (candado R-4) — BITÁCORA del ORDEN de llamadas a Stripe (`create:<pi>` / `cancel:<pi>`).
   * La sustitución del reintento (§4-R.2) debe CANCELAR el PI viejo antes de CREAR el nuevo; solo
   * el orden observado lo demuestra.
   */
  public readonly callLog: string[] = [];
  /**
   * Stripe REAL devuelve el MISMO PaymentIntent ante la misma `idempotencyKey` (24 h). El doble lo
   * modela: es la garantía H2 («pi-order-<id>» server-side ⇒ un reintento no crea dos PI»), y sin
   * ella el doble sería MENOS estricto que Stripe justo en la propiedad que se mide.
   */
  private readonly byIdempotencyKey = new Map<string, { id: string; clientSecret: string }>();

  constructor(config: ConfigService) {
    super(config);
  }

  /**
   * §BOVEDA-COBRADA-SIN-PIEZAS — Stripe LENTO: la PRÓXIMA creación de PaymentIntent se queda esperando hasta que el test llame al
   * `release` devuelto (modela la petición 1 detenida «tras crear O1 y antes de adjuntar el PI»). Una sola vez por llamada.
   */
  private holdQueue: Promise<void>[] = [];
  holdNextCreate(): () => void {
    let release!: () => void;
    this.holdQueue.push(new Promise<void>((r) => (release = r)));
    return release;
  }

  /** §BOVEDA-COBRADA-SIN-PIEZAS (punto 2): el doble no tiene vouchers; el test los guioniza con `voucherUntil`. */
  public voucherUntil: Date | null = null;
  async getPendingVoucherExpiry(_paymentIntentId: string): Promise<Date | null> {
    await this.slowRead();
    if (this.stripeDown) return null; // como el real: un fallo de lectura ⇒ `null`
    return this.voucherUntil;
  }

  async createPaymentIntent(params: {
    amountCents: number;
    metadata: Record<string, string>;
    idempotencyKey?: string;
  }): Promise<{ id: string; clientSecret: string }> {
    const hold = this.holdQueue.shift();
    if (hold) await hold;
    if (params.idempotencyKey && this.byIdempotencyKey.has(params.idempotencyKey)) {
      const same = this.byIdempotencyKey.get(params.idempotencyKey)!;
      this.callLog.push(`replay:${same.id}`);
      return same;
    }
    const id = `pi_e2e_${randomUUID().replace(/-/g, '')}`;
    this.createdIntents.push({ id, amountCents: params.amountCents, metadata: params.metadata });
    this.callLog.push(`create:${id}`);
    const pi = { id, clientSecret: `${id}_secret_e2e` };
    if (params.idempotencyKey) this.byIdempotencyKey.set(params.idempotencyKey, pi);
    return pi;
  }

  /**
   * v1.68 (§4-R.2 REUSO) — el mismo PI, releído: `clientSecret` determinista a partir del id (igual
   * que lo emitió `createPaymentIntent`), estado según lo cancelado por el doble.
   */
  async retrievePaymentIntent(
    paymentIntentId: string,
  ): Promise<{ id: string; status: string; clientSecret: string }> {
    await this.slowRead();
    if (this.stripeDown) throw new Error('e2e: Stripe down');
    return {
      id: paymentIntentId,
      status: this.canceledIntents.includes(paymentIntentId) ? 'canceled' : 'requires_payment_method',
      clientSecret: `${paymentIntentId}_secret_e2e`,
    };
  }

  /**
   * 💰 v1.84 LIVE-5 (§14.5) — el estado del cobro, guionizable por PI. Sin guion ⇒ `chargeStateDefault` (cobro limpio
   * del modo actual). `'down'` lanza el `503` de la implementación real. `chargeStateCalls` cuenta las lecturas (CS-6).
   */
  public chargeStateDefault: 'clean' | 'disputed' | 'other' | 'down' = 'clean';
  public readonly chargeStateByIntent = new Map<string, 'clean' | 'disputed' | 'other' | 'down'>();
  public readonly chargeStateCalls: string[] = [];

  async chargeState(paymentIntentId: string): Promise<ChargeState> {
    this.chargeStateCalls.push(paymentIntentId);
    const g = this.chargeStateByIntent.get(paymentIntentId) ?? this.chargeStateDefault;
    if (g === 'down') {
      throw BusinessException.retriable('PAYMENT_PROVIDER_UNAVAILABLE', 'e2e: Stripe down');
    }
    if (g === 'other') return { mode: 'other' };
    return { mode: 'current', disputed: g === 'disputed', amountRefundedCents: 0 };
  }

  /**
   * ⭐ v1.80 (§M4-SHIP.12) — DOBLE DE STRIPE CON ESTADO para los reembolsos: impone lo que impone Stripe
   * (⛔ no reembolsar más de lo cobrado por PI; idempotencia por llave) y CUENTA llamadas
   * (`refundCreateCalls`). Guionizable: `refundOutcome` = `'ok'` (pending) · `'succeeded'` ·
   * `'transient'` (lanza un error de red: la fila debe quedar `requested`) · `'definitive'` (lanza
   * `StripeInvalidRequestError`: la fila debe pasar a `failed`). `refundDelayMs` retarda la llamada.
   */
  public refundOutcome: 'ok' | 'succeeded' | 'transient' | 'definitive' = 'ok';
  public refundDelayMs = 0;
  public readonly refundCreateCalls: { paymentIntentId: string; amountCents: number; idempotencyKey: string }[] = [];
  public readonly refundListCalls: string[] = [];
  /** Lo cobrado por PI (para el tope «no más de lo cobrado»). Sin fila ⇒ sin tope (PI desconocido). */
  public readonly chargedByIntent = new Map<string, number>();
  public readonly refundsByIntent = new Map<string, { id: string; status: string; metadata: Record<string, string>; amountCents: number }[]>();
  private readonly refundByIdempotencyKey = new Map<string, { id: string; status: string }>();

  async createRefund(params: {
    paymentIntentId: string;
    amountCents: number;
    idempotencyKey: string;
    metadata: Record<string, string>;
  }): Promise<{ id: string; status: string }> {
    if (this.refundDelayMs > 0) await new Promise((r) => setTimeout(r, this.refundDelayMs));
    this.refundCreateCalls.push({ paymentIntentId: params.paymentIntentId, amountCents: params.amountCents, idempotencyKey: params.idempotencyKey });
    if (this.refundOutcome === 'transient') {
      throw new Stripe.errors.StripeConnectionError({ message: 'e2e: network down', type: 'api_connection_error' } as any);
    }
    if (this.refundOutcome === 'definitive') {
      throw new Stripe.errors.StripeInvalidRequestError({ message: 'e2e: charge_disputed', type: 'invalid_request_error', code: 'charge_disputed' } as any);
    }
    const replay = this.refundByIdempotencyKey.get(params.idempotencyKey);
    if (replay) return replay;
    const charged = this.chargedByIntent.get(params.paymentIntentId);
    const already = (this.refundsByIntent.get(params.paymentIntentId) ?? []).reduce((a, r) => a + r.amountCents, 0);
    if (charged !== undefined && already + params.amountCents > charged) {
      throw new Stripe.errors.StripeInvalidRequestError({ message: `e2e: refund ${params.amountCents} exceeds remaining ${charged - already}`, type: 'invalid_request_error', code: 'charge_already_refunded' } as any);
    }
    const id = `re_e2e_${randomUUID().replace(/-/g, '')}`;
    const status = this.refundOutcome === 'succeeded' ? 'succeeded' : 'pending';
    const rec = { id, status, metadata: params.metadata, amountCents: params.amountCents };
    this.refundsByIntent.set(params.paymentIntentId, [...(this.refundsByIntent.get(params.paymentIntentId) ?? []), rec]);
    this.refundByIdempotencyKey.set(params.idempotencyKey, { id, status });
    return { id, status };
  }

  async listRefunds(paymentIntentId: string): Promise<{ id: string; status: string; metadata: Record<string, string> }[]> {
    this.refundListCalls.push(paymentIntentId);
    return (this.refundsByIntent.get(paymentIntentId) ?? []).map((r) => ({ id: r.id, status: r.status, metadata: r.metadata }));
  }

  /** Simula que la memoria de idempotencia de Stripe (24 h) caducó. */
  expireIdempotencyMemory(): void {
    this.refundByIdempotencyKey.clear();
  }

  /** Siembra un reembolso «hecho en Stripe» sin metadata (o con la de una fila) — para PS-10/PS-50. */
  seedStripeRefund(paymentIntentId: string, rec: { id?: string; status?: string; metadata?: Record<string, string>; amountCents: number }) {
    const r = { id: rec.id ?? `re_e2e_${randomUUID().replace(/-/g, '')}`, status: rec.status ?? 'succeeded', metadata: rec.metadata ?? {}, amountCents: rec.amountCents };
    this.refundsByIntent.set(paymentIntentId, [...(this.refundsByIntent.get(paymentIntentId) ?? []), r]);
    return r;
  }

  /**
   * I2 (QA) — sin este override, `getCardDetails` salía a la RED real con la clave dummy, fallaba y
   * devolvía `null`: la ruta que persiste `paymentMethodBrand`/`paymentMethodLast4` (§4-G.10) y el
   * bloque `payment` del `GuestOrderTrackingDTO` (§4-G.3) **nunca corrían en verde**. Devuelve una
   * tarjeta determinista, como haría Stripe con el charge liquidado.
   */
  async getCardDetails(_paymentIntentId: string): Promise<{ brand: string; last4: string } | null> {
    return { brand: 'visa', last4: '4242' };
  }

  /**
   * §D9 — el costo REAL de Stripe (`balance_transaction.fee`) que el doble devuelve al liquidar. `null` (por defecto) = Stripe
   * aún no lo trae ⇒ la fila queda con `stripeFeeCents` NULL y el P&L usa el estimado.
   */
  public stripeFeeCentsToReturn: number | null = null;
  async getStripeFeeCents(_paymentIntentId: string): Promise<number | null> {
    return this.stripeFeeCentsToReturn;
  }

  /**
   * B3 — el barrido solo libera si el PI queda CANCELADO. El doble por defecto cancela SIEMPRE, así
   * que por sí solo **nunca ejercita la rama peligrosa** (lo señaló QA). `cancelOutcome` permite
   * guionizar el comportamiento del Stripe REAL sin parchear la instancia a mano:
   *  - `'canceled'`            → cancela de verdad (camino feliz).
   *  - `'throws-succeeded'`   → LANZA como Stripe con un PI ya pagado, y el estado observable es
   *                              `succeeded` ⇒ la reserva NO se debe soltar.
   *  - `'throws-canceled'`    → LANZA pero el PI ya estaba cancelado ⇒ sí se puede soltar.
   *  - `'throws-unknown'`     → LANZA y el estado no se puede consultar ⇒ ante la duda, no soltar.
   *  - `'requires_capture'`   → responde un estado que NO es `canceled` ⇒ tampoco se suelta.
   */
  public cancelOutcome:
    | 'canceled'
    | 'throws-succeeded'
    | 'throws-canceled'
    | 'throws-unknown'
    | 'requires_capture' = 'canceled';

  /**
   * ⭐ **H-3 / I3 — RETARDO INYECTABLE de la cancelación (latencia de Stripe).**
   *
   * El doble por defecto responde en microsegundos, así que por sí solo nunca ejercita cuánto retiene
   * una petición mientras espera a un tercero (`stripe-in-tx-pool`, `pool-t1-supersede`).
   */
  public cancelDelayMs = 0;
  /**
   * POOL-T1 — Stripe CAÍDO tras el retardo: la cancelación LANZA y la lectura de estado (también la del
   * voucher y la del reuso) no responde nada útil. `readDelayMs` retrasa esas lecturas.
   */
  public stripeDown = false;
  public readDelayMs = 0;
  private async slowRead(): Promise<void> {
    if (this.readDelayMs > 0) await new Promise((r) => setTimeout(r, this.readDelayMs));
  }

  async cancelPaymentIntent(paymentIntentId: string): Promise<{ status: string }> {
    if (this.cancelDelayMs > 0) {
      await new Promise((r) => setTimeout(r, this.cancelDelayMs));
    }
    if (this.stripeDown) throw new Error('e2e: Stripe down');
    this.callLog.push(`cancel:${paymentIntentId}`);
    const spei = this.speiIntents.get(paymentIntentId);
    if (spei) {
      // Stripe real: un PI `succeeded` no se cancela (lanza); uno abierto se cancela y lo recibido VUELVE al saldo del Customer (`unapplied_from_payment`).
      if (spei.status === 'succeeded' || spei.status === 'processing') throw new Error(`You cannot cancel this PaymentIntent because it has a status of ${spei.status}.`);
      if (spei.status === 'requires_action') {
        this.cashBalance.set(spei.customerId, (this.cashBalance.get(spei.customerId) ?? 0) + spei.receivedCents);
        spei.receivedCents = 0;
        spei.status = 'canceled';
        this.canceledIntents.push(paymentIntentId);
      }
      return { status: 'canceled' };
    }
    switch (this.cancelOutcome) {
      case 'throws-succeeded':
        throw new Error(
          'You cannot cancel this PaymentIntent because it has a status of succeeded.',
        );
      case 'throws-canceled':
        throw new Error(
          'You cannot cancel this PaymentIntent because it has a status of canceled.',
        );
      case 'throws-unknown':
        throw new Error('network down');
      case 'requires_capture':
        return { status: 'requires_capture' };
      case 'canceled':
      default:
        this.canceledIntents.push(paymentIntentId);
        return { status: 'canceled' };
    }
  }

  // ===================================== §SPEI (API_CONTRACT_LAK_SPEI §B) — DOBLE CON ESTADO =====================================
  /** Capacidad de la cuenta guionizable: `speiCapabilityValue=false` modela «Stripe aún no tiene SPEI». Cuenta las lecturas. */
  public speiCapabilityValue = true;
  public speiCapabilityCalls = 0;
  async speiCapability(): Promise<SpeiCapability> {
    this.speiCapabilityCalls += 1;
    return this.speiCapabilityValue ? { available: true, source: 'payment_method_configurations' } : { available: false, source: 'payment_method_configurations', detail: 'customer_balance.available=false' };
  }

  public readonly speiCustomers = new Map<string, { id: string; email: string; metadata: Record<string, string> }>();
  /** Estado de cada PI SPEI: lo recibido sale de aplicar el saldo del Customer (modela customer_balance de Stripe). */
  public readonly speiIntents = new Map<string, { id: string; amountCents: number; customerId: string; status: 'requires_action' | 'processing' | 'succeeded' | 'canceled'; receivedCents: number; metadata: Record<string, string>; ref: string }>();
  private readonly speiByKey = new Map<string, string>();
  /** Saldo (`cash_balance`) por Customer, centavos. */
  public readonly cashBalance = new Map<string, number>();
  public speiCreateFails = false;
  /** Modela «Stripe respondió pero sin `next_action` con la CLABE» (instrucciones no legibles). */
  public speiInstructionsMissing = false;
  public readonly speiCreateCalls: { amountCents: number; customerId: string; idempotencyKey: string }[] = [];

  async createCustomer(params: { email: string; metadata: Record<string, string>; idempotencyKey: string }): Promise<{ id: string }> {
    const hit = this.speiCustomers.get(params.idempotencyKey);
    if (hit) return { id: hit.id };
    const id = `cus_e2e_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    this.speiCustomers.set(params.idempotencyKey, { id, email: params.email, metadata: params.metadata });
    this.callLog.push(`customer:${id}`);
    return { id };
  }

  private speiReadOfState(st: { id: string; amountCents: number; customerId: string; status: string; receivedCents: number; ref: string }): SpeiPaymentRead {
    const remaining = st.status === 'succeeded' ? 0 : st.amountCents - st.receivedCents;
    return {
      id: st.id,
      status: st.status,
      amountCents: st.amountCents,
      amountRemainingCents: st.status === 'requires_action' ? remaining : null,
      receivedCents: st.status === 'succeeded' ? st.amountCents : st.receivedCents,
      customerId: st.customerId,
      instructions:
        st.status === 'requires_action' && !this.speiInstructionsMissing
          ? { clabe: '646180110400000007', bankName: 'STP', reference: st.ref, amountRemainingCents: remaining, hostedInstructionsUrl: `https://payments.stripe.test/instructions/${st.id}` }
          : null,
    };
  }

  async createSpeiPaymentIntent(params: { amountCents: number; customerId: string; metadata: Record<string, string>; idempotencyKey: string }): Promise<SpeiPaymentRead> {
    if (!Number.isInteger(params.amountCents) || params.amountCents < StripeService.SPEI_MIN_CENTS) {
      throw BusinessException.validation('AMOUNT_TOO_LOW', 'below SPEI minimum', { minCents: StripeService.SPEI_MIN_CENTS });
    }
    if (this.speiCreateFails) throw new Stripe.errors.StripeConnectionError({ message: 'e2e: stripe down', type: 'api_connection_error' } as any);
    const hit = this.speiByKey.get(params.idempotencyKey);
    if (hit) {
      this.callLog.push(`replay:${hit}`);
      return this.speiReadOfState(this.speiIntents.get(hit)!);
    }
    const id = `pi_e2e_spei_${randomUUID().replace(/-/g, '')}`;
    this.speiCreateCalls.push({ amountCents: params.amountCents, customerId: params.customerId, idempotencyKey: params.idempotencyKey });
    const st = { id, amountCents: params.amountCents, customerId: params.customerId, status: 'requires_action' as const, receivedCents: 0, metadata: params.metadata, ref: `REF${id.slice(-8).toUpperCase()}` };
    this.speiIntents.set(id, st);
    this.speiByKey.set(params.idempotencyKey, id);
    this.createdIntents.push({ id, amountCents: params.amountCents, metadata: params.metadata });
    this.callLog.push(`create:${id}`);
    // Stripe aplica el saldo que el Customer YA tuviera (aquí el Customer es nuevo ⇒ 0).
    this.applyBalance(st);
    return this.speiReadOfState(st);
  }

  private applyBalance(st: { id: string; amountCents: number; customerId: string; status: string; receivedCents: number }): void {
    if (st.status !== 'requires_action') return;
    const bal = this.cashBalance.get(st.customerId) ?? 0;
    const take = Math.min(bal, st.amountCents - st.receivedCents);
    if (take <= 0) return;
    this.cashBalance.set(st.customerId, bal - take);
    st.receivedCents += take;
    if (st.receivedCents >= st.amountCents) (st as { status: string }).status = 'succeeded';
  }

  /** Simula una transferencia entrante al Customer (`fund_cash_balance`): suma al saldo y Stripe la aplica al PI abierto (más antiguo). */
  fundSpei(customerId: string, cents: number): { applied: number; balanceAfter: number; succeeded: string | null } {
    this.cashBalance.set(customerId, (this.cashBalance.get(customerId) ?? 0) + cents);
    let applied = 0;
    let succeeded: string | null = null;
    for (const st of this.speiIntents.values()) {
      if (st.customerId !== customerId || st.status !== 'requires_action') continue;
      const before = st.receivedCents;
      this.applyBalance(st);
      applied += st.receivedCents - before;
      if ((st.status as string) === 'succeeded') succeeded = st.id;
      break;
    }
    return { applied, balanceAfter: this.cashBalance.get(customerId) ?? 0, succeeded };
  }

  async retrieveSpeiPayment(paymentIntentId: string): Promise<SpeiPaymentRead> {
    const st = this.speiIntents.get(paymentIntentId);
    if (!st) throw new Error(`e2e: PI SPEI desconocido ${paymentIntentId}`);
    return this.speiReadOfState(st);
  }

  /** El PI «crudo» (para `spei-reconcile` y los eventos): la misma forma que Stripe devuelve. */
  rawSpeiPi(paymentIntentId: string): any {
    const st = this.speiIntents.get(paymentIntentId)!;
    const read = this.speiReadOfState(st);
    return {
      id: st.id,
      object: 'payment_intent',
      status: st.status,
      amount: st.amountCents,
      amount_received: st.status === 'succeeded' ? st.amountCents : 0,
      currency: 'mxn',
      customer: st.customerId,
      metadata: st.metadata,
      next_action: read.instructions
        ? { type: 'display_bank_transfer_instructions', display_bank_transfer_instructions: { amount_remaining: read.instructions.amountRemainingCents, currency: 'mxn', reference: st.ref, hosted_instructions_url: read.instructions.hostedInstructionsUrl, financial_addresses: [{ type: 'spei', spei: { clabe: read.instructions.clabe, bank_name: read.instructions.bankName } }] } }
        : null,
    };
  }

  async retrievePaymentIntentRaw(paymentIntentId: string): Promise<any> {
    if (this.speiIntents.has(paymentIntentId)) return this.rawSpeiPi(paymentIntentId);
    return { id: paymentIntentId, status: this.canceledIntents.includes(paymentIntentId) ? 'canceled' : 'requires_payment_method', amount: this.chargedByIntent.get(paymentIntentId) ?? 0, currency: 'mxn', metadata: {} };
  }

  async getCustomerCashBalanceCents(customerId: string): Promise<number> {
    return this.cashBalance.get(customerId) ?? 0;
  }

  /** Devoluciones de saldo: `'ok'` (pending) · `'succeeded'` · `'transient'` (lanza: se reintenta con backoff). */
  public balanceReturnOutcome: 'ok' | 'succeeded' | 'transient' = 'ok';
  public readonly balanceReturnCalls: { customerId: string; amountCents: number; idempotencyKey: string; metadata: Record<string, string> }[] = [];
  private readonly balanceReturnByKey = new Map<string, { id: string; status: string }>();
  public readonly balanceReturnStatus = new Map<string, string>();
  async createBalanceReturn(params: { customerId: string; amountCents: number; idempotencyKey: string; metadata: Record<string, string> }): Promise<{ id: string; status: string }> {
    this.balanceReturnCalls.push({ customerId: params.customerId, amountCents: params.amountCents, idempotencyKey: params.idempotencyKey, metadata: params.metadata });
    if (this.balanceReturnOutcome === 'transient') throw new Stripe.errors.StripeConnectionError({ message: 'e2e: network down', type: 'api_connection_error' } as any);
    const replay = this.balanceReturnByKey.get(params.idempotencyKey);
    if (replay) return replay;
    const bal = this.cashBalance.get(params.customerId) ?? 0;
    if (params.amountCents > bal) throw new Stripe.errors.StripeInvalidRequestError({ message: 'e2e: insufficient customer balance', type: 'invalid_request_error', code: 'balance_insufficient' } as any);
    this.cashBalance.set(params.customerId, bal - params.amountCents);
    const out = { id: `re_e2e_bal_${randomUUID().replace(/-/g, '').slice(0, 16)}`, status: this.balanceReturnOutcome === 'succeeded' ? 'succeeded' : 'pending' };
    this.balanceReturnByKey.set(params.idempotencyKey, out);
    this.balanceReturnStatus.set(out.id, out.status);
    return out;
  }

  async getRefundStatus(refundId: string): Promise<string | null> {
    return this.balanceReturnStatus.get(refundId) ?? null;
  }

  async getPaymentIntentStatus(paymentIntentId: string): Promise<string | null> {
    await this.slowRead();
    if (this.stripeDown) return null; // como el real: no se pudo consultar
    const spei = this.speiIntents.get(paymentIntentId);
    if (spei) return spei.status;
    switch (this.cancelOutcome) {
      case 'throws-succeeded':
        return 'succeeded';
      case 'throws-canceled':
        return 'canceled';
      case 'throws-unknown':
        return null;
      default:
        return this.canceledIntents.includes(paymentIntentId)
          ? 'canceled'
          : 'requires_payment_method';
    }
  }
}

export interface ApiResponse<T = any> {
  status: number;
  body: T;
  text: string;
  headers: http.IncomingHttpHeaders;
}

export interface ApiOptions {
  token?: string;
  json?: unknown;
  /** Body crudo (para el webhook firmado). Tiene prioridad sobre `json`. */
  rawBody?: string;
  headers?: Record<string, string>;
}

/**
 * ⭐⭐ **H-2 (QA, 2026-09-11) — la suite deja de depender del ORDEN en que jest la ejecute.**
 *
 * Seis suites (`fx-mode`, `auth-throttle`, `graded-estimate`, `graded-estimate-inv-d-inverse`,
 * `graded-estimate-degrade-market-ref`, `price-reference-variant-unique`) **no llamaban a
 * `seedE2E`**: pasaban porque *otra* suite lo había hecho antes en el mismo proceso
 * (`maxWorkers: 1`, BD compartida). Medido sobre BD VIRGEN: `fx-mode` cae con
 * `login failed for admin@e2e.local: 401` y se lleva sus 19 tests. Eso es una mina en CI — basta
 * que jest reordene (`--randomize`, `-t`, un `--shard`) o que alguien corra una suite sola.
 *
 * El arreglo va **en el ancestro común**, no en seis `beforeAll` que el séptimo volvería a olvidar:
 * toda suite que levanta la app pasa por `E2EHarness.create()`, así que la siembra se hereda **por
 * construcción**. Es idempotente y memoizada por proceso:
 *  - si el fixture ya está en la BD (o ya se sembró en este proceso) ⇒ **no-op**, cero coste;
 *  - si no ⇒ siembra ANTES de que la primera suite golpee la app.
 *
 * ⛔ No sustituye al `seedE2E` explícito de las suites que **exigen fixture limpio** (`seedE2E` es
 * destructivo y acotado: resetea órdenes, disputas y precios de los usuarios/cartas del fixture).
 * Esto solo garantiza el PISO: que nunca se corra contra una BD sin sembrar.
 */
let seededInThisProcess = false;

export async function ensureSeeded(prisma: PrismaService): Promise<void> {
  if (seededInThisProcess) return;
  seededInThisProcess = true;
  const yaEsta = await prisma.user.count({ where: { email: E2E_USERS.admin.email } });
  if (yaEsta > 0) return;
  // eslint-disable-next-line no-console
  console.warn('[e2e] BD sin fixture sintético: sembrando (H-2, siembra heredada del arnés).');
  await seedE2E(prisma as unknown as PrismaClient);
}

/** §FOTO-STOCK §8: cierra (`abandonada`) las solicitudes ABIERTAS de los clientes del fixture; para suites que acumulan muchas por persona. */
export async function closeOpenSellRequests(prisma: PrismaService): Promise<void> {
  await prisma.sellRequest.updateMany({
    where: { user: { email: { in: [E2E_USERS.customer.email, E2E_USERS.customer2.email] } }, status: { notIn: ['pagada', 'rechazada', 'abandonada', 'expirada'] } },
    data: { status: 'abandonada' },
  });
}

export class E2EHarness {
  private constructor(
    public readonly app: INestApplication,
    public readonly baseUrl: string,
    public readonly prisma: PrismaService,
    public readonly stripe: TestStripeService,
  ) {}

  /**
   * @param customize v1.80.9.1 (STF-32): sustituciones ADICIONALES de proveedores sobre el `AppModule` real (p. ej. el
   * almacén de intentos por un `ResilientLoginAttemptStore` sobre un Redis doble). Sin él, la app de siempre.
   */
  static async create(customize?: (b: TestingModuleBuilder) => TestingModuleBuilder): Promise<E2EHarness> {
    const base = Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(StripeService)
      .useClass(TestStripeService);
    const moduleRef = await (customize ? customize(base) : base).compile();

    const app = moduleRef.createNestApplication();

    // Réplica EXACTA de la configuración de main.ts (raw body para el webhook incluido).
    // v1.80 (C7-18): `trust proxy` también — faltaba, y sin él `X-Forwarded-For` no llegaba a `req.ip`.
    applyTrustProxy(app.getHttpAdapter().getInstance());
    app.setGlobalPrefix('api/v1');
    // v1.84 (LIVE-7): los parsers salen de la MISMA función que usa main.ts (webhook raw, CSP ≤ 16 KB, JSON).
    applyBodyParsers(app);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: false }));
    app.useGlobalFilters(new AllExceptionsFilter());

    await app.init();
    await app.listen(0);
    const server = app.getHttpServer();
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}/api/v1`;

    const prisma = app.get(PrismaService);
    const stripe = app.get(StripeService) as TestStripeService;
    // H-2: piso de siembra heredado por TODA suite que levanta la app (ver `ensureSeeded`).
    await ensureSeeded(prisma);
    // 💰 v1.113⟨portada⟩ (M-94, §DYN.5): cada suite arranca SIN precio del día. La BD es compartida entre suites y una
    // fila calculada por la suite anterior (con un dial que luego restauró por escritura directa, que no es una puerta y
    // no dispara cálculo) no es estado de ESTA suite. Sin fila, lo exhibido y lo cobrado salen del cuerpo único en vivo
    // (§DYN.5.6), que es lo que las suites anteriores a M-94 dan por supuesto; las que miden la fila la escriben ellas.
    await prisma.listingPrice.deleteMany({});
    // §FOTO-STOCK §8: cada suite arranca sin solicitudes de venta ABIERTAS de los clientes del fixture. La BD es compartida y las
    // suites anteriores dejan solicitudes vivas; sumadas toparían el máximo por persona (la que lo mide, `buylist-open-limit`, siembra las suyas).
    await closeOpenSellRequests(prisma);
    // 💰 D9 (§8.2): sin `listing_price_formula_version` vigente `isFormulaStale()` es true y `currentRowsFor` IGNORA las filas
    // (en BD nueva el scheduler está apagado y nadie la escribe). Cada suite arranca con la versión de los diales de AHORA, como
    // en producción tras el recálculo; la suite que mide el arranque sin versión la borra ella (d9-formula-version).
    const lps = app.get(ListingPriceService);
    const ver = formulaVersionOf(await app.get(SettingsService).getIvaDials());
    await prisma.configSetting.upsert({
      where: { key: LISTING_PRICE_FORMULA_VERSION_KEY },
      create: { key: LISTING_PRICE_FORMULA_VERSION_KEY, valueJson: { v: ver, doneAt: new Date().toISOString() } },
      update: { valueJson: { v: ver, doneAt: new Date().toISOString() } },
    });
    lps.resetFormulaStaleCache();
    return new E2EHarness(app, baseUrl, prisma, stripe);
  }

  async close(): Promise<void> {
    await this.app.close();
  }

  /** Petición HTTP real contra la app (JSON por defecto; `rawBody` para el webhook). */
  api<T = any>(method: string, path: string, opts: ApiOptions = {}): Promise<ApiResponse<T>> {
    return new Promise((resolve, reject) => {
      const url = new URL(this.baseUrl + path);
      const data = opts.rawBody ?? (opts.json !== undefined ? JSON.stringify(opts.json) : undefined);
      const headers: Record<string, string> = { accept: 'application/json', ...(opts.headers ?? {}) };
      if (opts.rawBody === undefined && opts.json !== undefined) headers['content-type'] = 'application/json';
      if (data !== undefined) headers['content-length'] = String(Buffer.byteLength(data));
      if (opts.token) headers['authorization'] = `Bearer ${opts.token}`;

      const req = http.request(
        { hostname: url.hostname, port: url.port, path: url.pathname + url.search, method, headers },
        (res) => {
          let chunks = '';
          res.on('data', (c) => (chunks += c));
          res.on('end', () => {
            let body: unknown;
            try {
              body = chunks ? JSON.parse(chunks) : undefined;
            } catch {
              body = undefined;
            }
            resolve({ status: res.statusCode ?? 0, body: body as T, text: chunks, headers: res.headers });
          });
        },
      );
      req.on('error', reject);
      if (data !== undefined) req.write(data);
      req.end();
    });
  }

  /** Login → accessToken. */
  async login(email: string, password: string): Promise<string> {
    const res = await this.api('POST', '/auth/login', { json: { email, password } });
    if (res.status !== 200) {
      throw new Error(`login failed for ${email}: ${res.status} ${res.text}`);
    }
    return (res.body as { accessToken: string }).accessToken;
  }

  /**
   * Construye y ENVÍA un evento de webhook Stripe FIRMADO al endpoint real.
   * La firma se genera con el SDK (offline) usando el mismo `STRIPE_WEBHOOK_SECRET`
   * que verifica el backend. Devuelve la respuesta HTTP del handler.
   */
  async sendStripeWebhook(event: {
    id?: string;
    type: string;
    data: { object: Record<string, unknown> };
  }): Promise<ApiResponse> {
    const payload = JSON.stringify({
      id: event.id ?? `evt_e2e_${randomUUID().replace(/-/g, '')}`,
      object: 'event',
      api_version: '2024-06-20',
      created: Math.floor(Date.now() / 1000),
      type: event.type,
      data: event.data,
    });
    const signer = new Stripe('sk_test_e2e_dummy', { apiVersion: '2024-06-20' as Stripe.LatestApiVersion });
    const header = signer.webhooks.generateTestHeaderString({ payload, secret: webhookSecret() });
    return this.api('POST', '/webhooks/stripe', {
      rawBody: payload,
      headers: { 'content-type': 'application/json', 'stripe-signature': header },
    });
  }
}
