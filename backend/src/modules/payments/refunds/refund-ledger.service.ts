/**
 * §M4-SHIP.2/.7/.8/.17.6 — EL LIBRO DE REEMBOLSOS `PaymentRefund` y la ÚNICA conversación con Stripe.
 *
 *  - `createRows(tx, …)`: las filas nacen `requested` DENTRO de la tx del acto que las origina, con su llave de
 *    negocio única (`item:<shipmentItemId>` · `order-rest:<orderId>` · `ship-fee:<shipmentRequestId>` ·
 *    `order-full:<orderId>` · `case:<caseId>` · `item-delivered:<orderItemId>`), componentes CONGELADOS y bitácora
 *    `payment_refund.requested`. ⛔ Sin `skipDuplicates`: bajo candado un duplicado es un defecto ⇒ `P2002` ⇒ `409`.
 *    Candado `C-REF-1`: los ÚNICOS llamadores son el preparado, M3 (total y, v1.82, UNA carta tras la entrega),
 *    el reembolso del apartado y `closeWithdrawalIfEmpty` (solo desde `refund`/`void` del apartado).
 *  - `executeRefund(fila)` (un cuerpo; lo llaman el post-commit del preparado/caso/M3 y `retry`):
 *    0. RECLAMO (lease, SEC-SHIP-M2) fuera de toda tx larga; 1. `attemptCount > 1` ⇒ búsqueda PAGINADA en
 *    Stripe por `metadata.paymentRefundId`; 2. si no ⇒ `refunds.create` con `amount` y la llave del libro;
 *    3. CAS `where { id, status:'requested' }` → `submitted|succeeded`; definitivo ⇒ `failed`; transitorio ⇒
 *    se queda `requested` y libera el reclamo. Para `order_full`, la tx de confirmación llama `onFullRefund`
 *    (§18.2) y DESPUÉS, bajo su candado, escribe `Order → refunded` con `WHERE status = 'settled'` (M3, v1.80.8.3;
 *    supera el `IN (settled, refunded)` de SEC-SHIP-M5): `count 0` ⇒ relectura bajo candado y clasifica.
 *  - `AV-12` post-commit, best-effort, con sello `customerNotifiedAt` reclamado por `updateMany`.
 *  - El TOPE del operador (§M4-SHIP.8): `lockOperatorRefundGate` + `usedCents` en 24 h rodantes.
 */
import { ModuleRef } from '@nestjs/core';
import { lockShipmentWithBundles, returnWithdrawnToCustody } from '../../orders/vault-accessory-stock';
import { withdrawalCardsVerdict } from '../../shipments/withdrawal-cards';
import { afterAutoCloseVia } from '../../shipments/label-auto-close';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { MissingReason, PaymentRefund, PaymentRefundKind, Prisma, Role, ShippedRefundReason } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { RefundComponents, shipmentFeeRefundComponents, stripeDashboardRefundComponents } from '../../../common/money';
import { lockMissingFailureContext, reopenMissingOfferAfterFailure, unmarkOwedAfterFailedTotal } from '../../orders/vault-accessory-stock';
import { pieceDisplayIdentityOf } from '../../../common/piece-display-identity';
import { MAIL_PORT, MailPort } from '../../mail/mail.port';
import { StripeService } from '../stripe.service';
import { SettingsService } from '../../settings/settings.service';
import { SettingKey } from '../../settings/settings.constants';
import { readFrozenCardFacts } from '../../orders/order-item-card';
import { orderRefundedTemplate } from '../../orders/mail/order-notice.templates';
import { FullRefundService } from './full-refund.service';
import { StoreCreditService, storeCreditKeys } from '../../store-credit/store-credit.service';
import { CHARGE_FULLY_REFUNDED_ACTION, paymentRefundChain, refundCreditContext, splitSequence, ungrantedCreditCents } from './refund-credit';
import { Av12Params, refundNoticeTemplate } from './mail/refund-notice.templates';
import { OrderAccessTokenService } from '../../orders/order-access-token.service';
import { orderMailLinkOf, safeErrorTag } from '../../shipments/guest-mail-link';

/** Espacio del advisory lock de la PUERTA POR OPERADOR (§M4-SHIP.5 paso 6). Namespace propio. */
export const OPERATOR_REFUND_GATE_NAMESPACE = 80_125_061;
/** SEC-SHIP-M2: el reclamo del intento debe ser MAYOR que el timeout del cliente Stripe (prueba estática). */
export const REFUND_ATTEMPT_LEASE_MS = 5 * 60 * 1000;
/** Filas `requested` con más de esto ⇒ «atoradas» (`summary.stuckRefunds`). */
export const STUCK_REFUND_AFTER_MS = 10 * 60 * 1000;
/** Ventana rodante del tope del operador. */
export const OPERATOR_CAP_WINDOW_MS = 24 * 3600 * 1000;

/**
 * 💰 v1.95⟨pnl-finanzas⟩ (§M4-SHIP.20 B1) — actor de SISTEMA de una fila `stripe_dashboard`. ⚠️ MEDIDO: NO existe un
 * actor de sistema para `PaymentRefund` — `requestedByUserId` es `TEXT NOT NULL` SIN FK (m61) y `Role` no tiene
 * `system`; la convención de webhook del resto del código (`actorUserId/actorRole = null`) no cabe en columnas
 * NOT NULL. Sentinel documentado en BACKEND_NOTES §PNL-B1 (señalado al arquitecto). El `requestedByUserId` NO
 * referencia ninguna `User` (sin FK), así que un centinela no cuelga de nadie; el 24 h del operador aggrega por
 * `requestedByUserId` y este centinela nunca coincide con un operador real. La bitácora de creación SÍ usa el
 * actor NULL del webhook.
 */
export const SYSTEM_REFUND_ACTOR_ID = 'system:stripe-dashboard';
/** §2.6d (BWA-34): actor de SISTEMA del reembolso del envío de un pago tardío a un retiro cancelado o vacío (mismo criterio: sin FK). */
export const SYSTEM_EMPTY_FEE_ACTOR_ID = 'system:empty-shipment-fee';

export type Tx = Prisma.TransactionClient;

/** Llave única de la devolución del envío de un retiro vacío (§2.6d(a)). */
export const emptyFeeKey = (shipmentId: string): string => `ship-empty-fee:${shipmentId}`;

/**
 * §2.6d(a) — UNA sola llave idempotente `ship-empty-fee:<shipmentId>` para TODOS los caminos (webhook tardío, reembolso total que vacía un
 * retiro ya pagado). Se llama DENTRO de la tx que cancela el retiro. `createMany skipDuplicates` = `ON CONFLICT DO NOTHING`.
 * Devuelve el id de la fila si está `requested` (hay que ejecutarla post-commit), o `null`.
 */
export async function ensureEmptyShipmentFeeRow(
  tx: Tx,
  row: { id: string; totalCents: number; shippingFeeCents: number; ivaCents: number; processingFeeCents: number },
): Promise<string | null> {
  if (row.totalCents <= 0) return null;
  const key = emptyFeeKey(row.id);
  const c = shipmentFeeRefundComponents(row);
  const made = await tx.paymentRefund.createMany({
    data: [
      {
        idempotencyKey: key,
        kind: 'shipment_fee',
        shipmentRequestId: row.id,
        amountCents: c.amountCents,
        merchandiseCents: c.merchandiseCents,
        merchandiseIvaCents: c.merchandiseIvaCents,
        shippingCents: c.shippingCents,
        shippingIvaCents: c.shippingIvaCents,
        processingFeeCents: c.processingFeeCents,
        compensationCents: c.compensationCents,
        requestedByUserId: SYSTEM_EMPTY_FEE_ACTOR_ID,
        requestedByRole: Role.super_admin,
        reason: 'pago tardío a un retiro cancelado o vacío',
      },
    ],
    skipDuplicates: true,
  });
  if (made.count === 1) {
    const r = await tx.paymentRefund.findUniqueOrThrow({ where: { idempotencyKey: key } });
    await tx.auditLog.create({
      data: {
        actorUserId: null,
        actorRole: null,
        action: 'shipment.late_payment_refunded',
        entityType: 'ShipmentRequest',
        entityId: row.id,
        after: { refundId: r.id, amountCents: r.amountCents, idempotencyKey: key },
      },
    });
  }
  const r = await tx.paymentRefund.findUnique({ where: { idempotencyKey: key } });
  return r && r.status === 'requested' ? r.id : null;
}

export interface NewRefundRow {
  idempotencyKey: string;
  kind: PaymentRefundKind;
  orderId?: string | null;
  shipmentRequestId?: string | null;
  orderItemId?: string | null;
  shipmentItemId?: string | null;
  missingReason?: MissingReason | null;
  /** v1.82 (§PNL.2): solo `item_delivered` (CHECK `PaymentRefund_item_delivered_chk`). */
  deliveredReason?: ShippedRefundReason | null;
  components: RefundComponents;
  replacementCaseId?: string | null;
  reason?: string | null;
  /**
   * 💰 v1.86⟨accesorios⟩ (§AC.18.2): la forma de una fila de ACCESORIO — `item_missing` ⇒ renglón + línea de envío +
   * `accessoryQty` (+ `missingReason`); `item_delivered` ⇒ renglón + `accessoryQty`, ⛔ sin línea de envío. Nunca junto a
   * `orderItemId`/`shipmentItemId` (los CHECK de M-73 lo impiden).
   */
  orderAccessoryLineId?: string | null;
  shipmentAccessoryLineId?: string | null;
  accessoryQty?: number | null;
  /** §BOVEDA-WA-ACC (2.4): el faltante de un accesorio al preparar la COLOCACIÓN (`item_missing` con renglón y SIN línea de envío). */
  vaultPlacementAccessoryItemId?: string | null;
  /** §BOVEDA-WA-ACC 2.6i: faltante de un componente de PAQUETE (`vacc-wmissing:`): paquete, unidades que cubre y si lleva el residuo (congelados en la fila). */
  accBundleId?: string | null;
  bundleUnits?: number | null;
  carriesResidue?: boolean;
  /** §2.6j: la fila nace de una obligación pendiente tras el reembolso total (el reintento de una fila `failed` con `owedAfterTotal`). */
  owedAfterTotal?: boolean;
}

export interface RefundActor {
  id: string;
  role: Role;
}

export interface PaymentRefundDTO {
  id: string;
  kind: PaymentRefundKind;
  status: PaymentRefund['status'];
  amountCents: number;
  /** §CREDITO-TIENDA §6: la parte de `amountCents` que vuelve como crédito (a Stripe va el resto). */
  creditCents: number;
  /** §CREDITO-TIENDA: `amountCents − creditCents`, lo que va a la tarjeta. */
  cardCents: number;
  missingReason: MissingReason | null;
  /** v1.82 (§PNL.2, aditivo): por qué se reembolsó una carta YA ENTREGADA (`item_delivered`); `null` en los demás. */
  deliveredReason: ShippedRefundReason | null;
  requestedAt: string;
  requestedBy: { userId: string; name: string | null; role: Role };
  submittedAt: string | null;
  succeededAt: string | null;
  failedAt: string | null;
  failureCode: string | null;
}

export type ExecuteOutcome =
  | { kind: 'done'; row: PaymentRefund }
  | { kind: 'in_progress'; attemptStartedAt: Date }
  | { kind: 'not_requested'; row: PaymentRefund };

/**
 * v1.82 (§PNL.2) — lectores de `PaymentRefundKind` (inventario en BACKEND_NOTES §PNL-money):
 *  - `AV12_CARD_KINDS`: las filas que el aviso AV-12 nombra carta por carta (la carta que no salió, la del caso y la que
 *    llegó mal tras la entrega). `order_remaining`/`shipment_fee`/`order_full` no nombran carta.
 *  - `SUPER_ADMIN_ONLY_RETRY_KINDS`: las que el operador no reintenta (`retry`): son actos del súper-admin.
 */
export const AV12_CARD_KINDS: readonly PaymentRefundKind[] = ['item_missing', 'case_refund', 'item_delivered'];
export const SUPER_ADMIN_ONLY_RETRY_KINDS: readonly PaymentRefundKind[] = ['order_full', 'case_refund', 'item_delivered'];

/** Lo que el `WHERE` de todo lector de «no fallidas» comparte. */
export const NON_FAILED: Prisma.PaymentRefundWhereInput = { status: { not: 'failed' } };

@Injectable()
export class RefundLedgerService {
  private readonly logger = new Logger(RefundLedgerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    private readonly settings: SettingsService,
    private readonly fullRefund: FullRefundService,
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
    // 💰 v1.81 (§M4-SHIP.19.8): post-commit de la cancelación automática de la guía (por token; ⛔ ciclo de módulos).
    @Optional() private readonly moduleRef?: ModuleRef,
    // 🔒 v1.80.12.16 (§M4-SHIP.19.35.1): la liga del invitado en `AV-12` (token nuevo SIN rotar, el MISMO cuerpo que los avisos de
    // envío). `@Optional()` por los tests unitarios legacy; sin él el invitado va sin CTA.
    @Optional() private readonly orderTokens?: OrderAccessTokenService,
    // §CREDITO-TIENDA: `@Optional()` solo por los unitarios legacy; abonar sin él LANZA (`grantCredit`).
    @Optional() private readonly storeCredit?: StoreCreditService,
  ) {}

  /**
   * 💰 §CREDITO-TIENDA §4 — abona la parte en crédito de una fila, en la tx que la pasó a `submitted|succeeded`. Llave
   * `refund:<id>`: repetir no abona dos veces (y la manual que sustituya a la fila usa la misma).
   */
  private async lockOrderForCredit(tx: Tx, row: Pick<PaymentRefund, 'orderId' | 'creditCents'>): Promise<void> {
    // Orden de candados `Order` → cuenta de crédito: la entrada del libro referencia la orden, y tomar la cuenta antes que
    // `Order` se interbloquea con el reembolso total. `FOR SHARE` basta y se toma ANTES del CAS de la fila.
    if (!row.creditCents || !row.orderId) return;
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${row.orderId} FOR SHARE`;
  }

  private async grantCredit(tx: Tx, row: Pick<PaymentRefund, 'id' | 'orderId' | 'creditCents'>): Promise<void> {
    if (!row.creditCents || !row.orderId) return;
    if (!this.storeCredit) throw new Error('StoreCreditService no disponible: no se puede abonar el reembolso');
    const order = await tx.order.findUniqueOrThrow({ where: { id: row.orderId }, select: { userId: true } });
    await this.storeCredit.refund(tx, {
      userId: order.userId as string,
      // Lo que su cadena ya abonó (faltante re-ofrecido) no se abona otra vez.
      amountCents: await ungrantedCreditCents(tx, row.orderId, row),
      idempotencyKey: storeCreditKeys.paymentRefund(row.id),
      orderId: row.orderId,
      paymentRefundId: row.id,
    });
  }

  /**
   * (b) — una fila que falla DESPUÉS de que Stripe devolvió todo el cargo: el total no le devolvió su parte en crédito (la contaba
   * como comprometida) ⇒ se abona aquí, con su llave `refund:<id>` (una sola vez; la manual que la sustituya la hereda).
   */
  private async grantCreditOfRowFailedAfterFullRefund(tx: Tx, row: PaymentRefund): Promise<void> {
    if (!row.creditCents || !row.orderId) return;
    await this.lockOrderForCredit(tx, row);
    const full = await tx.auditLog.findFirst({ where: { action: CHARGE_FULLY_REFUNDED_ACTION, entityId: row.orderId }, select: { id: true } });
    if (full) await this.grantCredit(tx, row);
  }

  // ================================================================ el libro

  /** Nacen las filas `requested` + una bitácora `payment_refund.requested` por fila, DENTRO de la tx. */
  async createRows(
    tx: Tx,
    rows: NewRefundRow[],
    actor: RefundActor,
    extraAudit: Record<string, unknown> = {},
  ): Promise<PaymentRefund[]> {
    if (rows.length === 0) return [];
    for (const r of rows) {
      if (!Number.isInteger(r.components.amountCents) || r.components.amountCents <= 0) {
        throw new Error(`createRows: amountCents must be a positive integer (${r.idempotencyKey})`);
      }
    }
    // 💰 §CREDITO-TIENDA §4: el reparto, bajo el candado de `Order` de esta tx. Orden sin crédito ⇒ todo 0, como siempre.
    const credit = new Map<string, number>();
    for (const orderId of new Set(rows.map((r) => r.orderId).filter((x): x is string => !!x))) {
      const own = rows.filter((r) => r.orderId === orderId);
      const chains = own.map((r) => paymentRefundChain({ id: r.idempotencyKey, idempotencyKey: r.idempotencyKey }));
      const ctx = await refundCreditContext(tx, orderId, { lock: true, reclaim: chains });
      splitSequence(ctx, own.map((r) => r.components.amountCents), chains).forEach((s, i) => credit.set(own[i].idempotencyKey, s.creditCents));
    }
    await tx.paymentRefund.createMany({
      data: rows.map((r) => ({
        creditCents: credit.get(r.idempotencyKey) ?? 0,
        idempotencyKey: r.idempotencyKey,
        kind: r.kind,
        orderId: r.orderId ?? null,
        shipmentRequestId: r.shipmentRequestId ?? null,
        orderItemId: r.orderItemId ?? null,
        shipmentItemId: r.shipmentItemId ?? null,
        missingReason: r.missingReason ?? null,
        deliveredReason: r.deliveredReason ?? null,
        amountCents: r.components.amountCents,
        merchandiseCents: r.components.merchandiseCents,
        merchandiseIvaCents: r.components.merchandiseIvaCents,
        shippingCents: r.components.shippingCents,
        shippingIvaCents: r.components.shippingIvaCents,
        processingFeeCents: r.components.processingFeeCents,
        compensationCents: r.components.compensationCents,
        replacementCaseId: r.replacementCaseId ?? null,
        requestedByUserId: actor.id,
        requestedByRole: actor.role,
        reason: r.reason ?? null,
        orderAccessoryLineId: r.orderAccessoryLineId ?? null,
        shipmentAccessoryLineId: r.shipmentAccessoryLineId ?? null,
        accessoryQty: r.accessoryQty ?? null,
        vaultPlacementAccessoryItemId: r.vaultPlacementAccessoryItemId ?? null,
        accBundleId: r.accBundleId ?? null,
        bundleUnits: r.bundleUnits ?? null,
        carriesResidue: r.carriesResidue ?? false,
        owedAfterTotal: r.owedAfterTotal ?? false,
      })),
    });
    const created = await tx.paymentRefund.findMany({ where: { idempotencyKey: { in: rows.map((r) => r.idempotencyKey) } } });
    for (const row of created) {
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: 'payment_refund.requested',
          entityType: row.orderId ? 'Order' : 'ShipmentRequest',
          entityId: row.orderId ?? (row.shipmentRequestId as string),
          after: { refundId: row.id, kind: row.kind, amountCents: row.amountCents, actorRole: actor.role, ...extraAudit },
        },
      });
    }
    return created;
  }

  /**
   * Lo ya devuelto o comprometido de una orden (el remanente reembolsable es `total − esto`): Σ filas NO fallidas y, en
   * una orden pagada con crédito (§CREDITO-TIENDA §4), además las manuales vivas y el crédito ya abonado sin fila viva.
   */
  async refundedNonFailedCents(db: Tx | PrismaService, orderId: string, reclaim: readonly string[] = []): Promise<number> {
    const agg = await db.paymentRefund.aggregate({ where: { orderId, ...NON_FAILED }, _sum: { amountCents: true } });
    // `reclaim`: el crédito ya abonado de la obligación que se va a reintentar no le resta remanente a ella misma.
    const ctx = await refundCreditContext(db as Tx, orderId, { reclaim });
    return (agg._sum.amountCents ?? 0) + (ctx?.extraRows.reduce((a, r) => a + r.amountCents, 0) ?? 0);
  }

  // ================================================================ el tope (§M4-SHIP.8)

  /** La PUERTA por operador: dos actos simultáneos del mismo operador no pasan los dos el tope. */
  async lockOperatorRefundGate(tx: Tx, actorUserId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${OPERATOR_REFUND_GATE_NAMESPACE}::int, hashtext(${actorUserId}))`;
  }

  /** `usedCents` del tope: filas del actor, `kind ≠ order_full`, `status ≠ failed`, `createdAt > now − 24 h`. UN cuerpo. */
  async operatorUsedCents(db: Tx | PrismaService, actorUserId: string, now = new Date()): Promise<number> {
    const agg = await db.paymentRefund.aggregate({
      where: {
        requestedByUserId: actorUserId,
        kind: { not: 'order_full' },
        status: { not: 'failed' },
        createdAt: { gt: new Date(now.getTime() - OPERATOR_CAP_WINDOW_MS) },
      },
      _sum: { amountCents: true },
    });
    return agg._sum.amountCents ?? 0;
  }

  async operatorCapCents(): Promise<number> {
    return this.settings.getNumber(SettingKey.OPERATOR_REFUND_CAP_24H_CENTS);
  }

  /**
   * Comprueba el tope (solo `vault_operator`) BAJO la puerta. Lanza `403 MONEY_OUT_LIMIT_EXCEEDED` (el caller
   * hace rollback y, DESPUÉS, audita `money_out.limit_blocked`).
   */
  async assertOperatorCap(tx: Tx, actor: RefundActor, planCents: number): Promise<void> {
    if (actor.role !== 'vault_operator' || planCents <= 0) return;
    await this.lockOperatorRefundGate(tx, actor.id);
    const cap = await this.operatorCapCents();
    const used = await this.operatorUsedCents(tx, actor.id);
    if (used + planCents > cap) {
      throw BusinessException.forbidden('MONEY_OUT_LIMIT_EXCEEDED', 'Operator 24h refund cap exceeded', {
        capCents: cap,
        usedCents: used,
        requestedCents: planCents,
      });
    }
  }

  // ================================================================ Stripe (§M4-SHIP.7 / .17.6)

  /**
   * `executeRefund(fila)` — un cuerpo. Devuelve el estado final de la fila. NUNCA lanza por Stripe: un fallo
   * de Stripe no revierte el acto que creó la fila (queda `requested` o `failed`).
   */
  async executeRefund(refundId: string, actor: RefundActor | null): Promise<ExecuteOutcome> {
    const now = new Date();
    // 0. reclamo (lease) — FUERA de toda transacción larga.
    const claimed = await this.prisma.paymentRefund.updateMany({
      where: {
        id: refundId,
        status: 'requested',
        OR: [{ attemptStartedAt: null }, { attemptStartedAt: { lt: new Date(now.getTime() - REFUND_ATTEMPT_LEASE_MS) } }],
      },
      data: { attemptStartedAt: now, attemptCount: { increment: 1 } },
    });
    const row = await this.prisma.paymentRefund.findUniqueOrThrow({
      where: { id: refundId },
      include: {
        order: { select: { id: true, stripePaymentIntentId: true } },
        shipmentRequest: { select: { id: true, stripePaymentIntentId: true } },
      },
    });
    if (claimed.count !== 1) {
      if (row.status !== 'requested') return { kind: 'not_requested', row };
      return { kind: 'in_progress', attemptStartedAt: row.attemptStartedAt ?? now };
    }
    // 💰 §CREDITO-TIENDA §4: a Stripe va lo que NO es crédito. Parte Stripe 0 ⇒ sin llamada (ni PaymentIntent): la
    // fila va `requested → succeeded` por la MISMA tx de confirmación.
    const stripeCents = row.amountCents - (row.creditCents ?? 0);
    if (stripeCents === 0) {
      return { kind: 'done', row: await this.applyStripeOutcome(row, null, 'succeeded', actor) };
    }
    const paymentIntentId = row.shipmentRequest?.stripePaymentIntentId ?? row.order?.stripePaymentIntentId ?? null;
    if (!paymentIntentId) {
      const failed = await this.markFailed(row.id, 'no_payment_intent', actor);
      return { kind: 'done', row: failed };
    }
    try {
      let stripeId: string | null = null;
      let stripeStatus = 'pending';
      // 1. hubo un intento anterior que pudo llegar a Stripe ⇒ buscar (PAGINADO) antes de crear.
      if (row.attemptCount > 1) {
        const existing = (await this.stripe.listRefunds(paymentIntentId)).find((r) => r.metadata?.paymentRefundId === row.id);
        if (existing) {
          stripeId = existing.id;
          stripeStatus = existing.status;
        }
      }
      // 2. si no ⇒ crear con `amount` y la llave del libro.
      if (!stripeId) {
        const created = await this.stripe.createRefund({
          paymentIntentId,
          amountCents: stripeCents,
          idempotencyKey: row.idempotencyKey,
          metadata: { paymentRefundId: row.id, key: row.idempotencyKey },
        });
        stripeId = created.id;
        stripeStatus = created.status;
      }
      // 3. CAS al libro (+ la tx de confirmación de `order_full`).
      return { kind: 'done', row: await this.applyStripeOutcome(row, stripeId, stripeStatus, actor) };
    } catch (e) {
      const { definitive, code } = StripeService.classifyRefundError(e);
      if (definitive) {
        this.logger.error(`Stripe rechazó el reembolso ${row.id} (${row.idempotencyKey}): ${code} — ${(e as Error).message}`);
        return { kind: 'done', row: await this.markFailed(row.id, code, actor) };
      }
      this.logger.warn(`Stripe transitorio en el reembolso ${row.id}: ${code} — ${(e as Error).message}; queda requested.`);
      // Error transitorio ⇒ libera el reclamo (el propio).
      await this.prisma.paymentRefund.updateMany({ where: { id: row.id, attemptStartedAt: now }, data: { attemptStartedAt: null } });
      return { kind: 'done', row: await this.prisma.paymentRefund.findUniqueOrThrow({ where: { id: row.id } }) };
    }
  }

  /**
   * La tx de CONFIRMACIÓN (§M4-SHIP.18.2 M5, norma v1.80.7.2), el mismo orden que el webhook `charge.refunded`:
   * (1) CAS de la fila `requested → submitted|succeeded`; si es `order_full` y el CAS ganó, (3)
   * `onFullRefund(tx, { orderId }, 'm3', actor)` (envíos → piezas → `Order FOR UPDATE`, sello) SIN mirar
   * `Order.status` — el cierre por reembolso total procede aunque la orden esté en `chargeback`, como en el
   * webhook; (4) `Order → refunded` con `WHERE status='settled'` bajo ese mismo candado; y DESPUÉS de (4), la
   * relectura bajo candado clasifica: `count 1` ⇒ transicionó ⇒ `AV-3` post-commit (5); `refunded` ⇒ éxito (el
   * webhook llegó antes, SEC-SHIP-M5); `chargeback` ⇒ `log warn` (cierre hecho, estado conservado, sin `AV-3`);
   * cualquier otro ⇒ `log error` (invariante: desde `settled` solo se llega a `refunded` o `chargeback`).
   */
  private async applyStripeOutcome(
    row: PaymentRefund,
    /** `null` ⇔ la fila no tiene parte Stripe (toda en crédito). */
    stripeId: string | null,
    stripeStatus: string,
    actor: RefundActor | null,
  ): Promise<PaymentRefund> {
    const now = new Date();
    if (stripeStatus === 'failed' || stripeStatus === 'canceled') {
      return this.markFailed(row.id, `stripe_${stripeStatus}`, actor, stripeId ?? undefined);
    }
    const succeeded = stripeStatus === 'succeeded';
    const closedShipmentIds: string[] = [];
    const result = await this.prisma.$transaction(async (tx) => {
      // `order_full` no: su pasada toma envíos → piezas → `Order FOR UPDATE` y abona ya con ese candado.
      if (row.kind !== 'order_full') await this.lockOrderForCredit(tx, row);
      const cas = await tx.paymentRefund.updateMany({
        where: { id: row.id, status: 'requested' },
        data: {
          status: succeeded ? 'succeeded' : 'submitted',
          stripeRefundId: stripeId,
          submittedAt: now,
          ...(succeeded ? { succeededAt: now } : {}),
          attemptStartedAt: null,
        },
      });
      if (cas.count !== 1) return { notify: false };
      // §CREDITO-TIENDA: el abono va AL FINAL (orden de candados: filas del llamador → cuenta de crédito).
      if (row.kind !== 'order_full' || !row.orderId) {
        await this.grantCredit(tx, row);
        return { notify: false };
      }
      // 🔒 v1.80.7 (§M4-SHIP.18.2 M5, punto 17 · techlead) — EL ORDEN DEL WEBHOOK, un solo orden en los dos escritores:
      // (3) `onFullRefund` toma envíos → piezas → `Order FOR UPDATE` y sella; (4) `Order → refunded` BAJO ese mismo
      // candado. Antes (4) iba antes de (3): esta tx sostenía `Order` mientras pedía el retiro, y `prepared` de un
      // retiro (envío → piezas → `Order`) sostenía el retiro mientras pedía `Order` ⇒ `40P01`. La caza: PS-57c.
      // 🔒💰 v1.80.7.2 (D-a del techlead sobre `59a0c1f`) — el paso (2), una lectura SIN candado de `Order.status` que
      // cortaba antes de (3) si la orden no estaba `settled|refunded`, SE QUITÓ: una lectura sin candado no decide
      // nada (la orden podía pasar a `chargeback` entre ella y el `FOR UPDATE`, y entonces la pasada SÍ escribía y el
      // log mentía), y el cierre por reembolso total procede aunque haya contracargo — igual que el webhook
      // (`payments.service.ts · onChargeRefunded`): un hecho de Stripe, una consecuencia. La caza: PS-57d.
      const pass = await this.fullRefund.onFullRefund(tx, { orderId: row.orderId }, 'm3', actor?.id ?? null);
      closedShipmentIds.push(...(pass?.closedShipmentIds ?? []));
      // `count 1` ⇒ esta tx hizo la TRANSICIÓN `settled → refunded` y manda `AV-3` (una vez).
      const transitioned = await tx.order.updateMany({
        where: { id: row.orderId, status: 'settled' },
        data: { status: 'refunded', refundedAt: now },
      });
      if (transitioned.count === 0) {
        // Relectura BAJO el candado de fila que (3) ya tomó (`FOR UPDATE` en el paso (d) de la pasada): clasifica.
        const after = await tx.order.findUniqueOrThrow({ where: { id: row.orderId }, select: { status: true } });
        if (after.status === 'chargeback') {
          this.logger.warn(
            `order_full ${row.id}: orden ${row.orderId} en contracargo: cierre por reembolso total hecho (sello, revisión ` +
              `manual, colocación); su estado chargeback se conserva y no hay AV-3; mismo desenlace que charge.refunded.`,
          );
        } else if (after.status !== 'refunded') {
          // Invariante: desde `settled` solo se llega a `refunded` o `chargeback` (y de `chargeback` a `settled` al
          // ganar la disputa). Un estado distinto aquí es un escritor que la norma no conoce.
          this.logger.error(
            `order_full ${row.id}: la orden ${row.orderId} está ${after.status} bajo candado tras el cierre por reembolso ` +
              `total (inesperado: desde settled solo se llega a refunded o chargeback); la fila conserva su estado nuevo.`,
          );
        }
      }
      await this.grantCredit(tx, row);
      return { notify: transitioned.count === 1 };
    });
    // 💰 §M4-SHIP.19.8: la guía de los envíos cerrados se cancela en Skydropx DESPUÉS del commit (best-effort).
    await afterAutoCloseVia(this.moduleRef, closedShipmentIds);
    if (result.notify && row.orderId) await this.sendOrderRefundedNotice(row.orderId);
    // PROJECTION-EXEMPT: fila INTERNA del libro; todo caller proyecta con `toDtos` antes de responder.
    return this.prisma.paymentRefund.findUniqueOrThrow({ where: { id: row.id } });
  }

  private async markFailed(refundId: string, code: string, actor: RefundActor | null, stripeId?: string): Promise<PaymentRefund> {
    await this.prisma.$transaction(async (tx) => {
      // §2.6i/§2.6j: orden único de candados (paquete → retiro → pedido → línea) ANTES de marcar la fila, y `failedAt` tomado bajo ellos
      // (su orden con el sello del total es el orden de commit; la obligación tras el total la decide `owedAfterTotal`).
      const pre = await tx.paymentRefund.findUnique({ where: { id: refundId }, select: { idempotencyKey: true } });
      if (pre) await lockMissingFailureContext(tx, pre.idempotencyKey);
      const now = new Date();
      const cas = await tx.paymentRefund.updateMany({
        where: { id: refundId, status: 'requested' },
        data: { status: 'failed', failureCode: code, failedAt: now, attemptStartedAt: null, ...(stripeId ? { stripeRefundId: stripeId } : {}) },
      });
      if (cas.count !== 1) return;
      const row = await tx.paymentRefund.findUniqueOrThrow({ where: { id: refundId } });
      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          actorRole: actor?.role ?? null,
          action: 'payment_refund.failed',
          entityType: row.orderId ? 'Order' : 'ShipmentRequest',
          entityId: row.orderId ?? (row.shipmentRequestId as string),
          after: { refundId, kind: row.kind, amountCents: row.amountCents, failureCode: code },
        },
      });
      // §2.6d (BWA-35): el faltante de un retiro cuya fila falló DEFINITIVO vuelve a `offered` (reintento con llave nueva).
      await reopenMissingOfferAfterFailure(tx, row.idempotencyKey);
      // §2.6j: un total M3 que falla no dejó obligaciones tras el total.
      if (row.kind === 'order_full' && row.orderId) await unmarkOwedAfterFailedTotal(tx, row.orderId);
      await this.grantCreditOfRowFailedAfterFullRefund(tx, row);
    });
    // PROJECTION-EXEMPT: fila INTERNA del libro; todo caller proyecta con `toDtos` antes de responder.
    return this.prisma.paymentRefund.findUniqueOrThrow({ where: { id: refundId } });
  }

  /**
   * §9 (v1.80) — `charge.refund.updated` / `refund.updated`: concilia UNA fila por `metadata.paymentRefundId`.
   * `succeeded` ⇒ `submitted|requested → succeeded`; `failed|canceled` ⇒ `→ failed`. Sin metadata ⇒ solo log.
   */
  async onRefundUpdated(refund: { id: string; status: string | null; metadata?: Record<string, string> | null }): Promise<void> {
    const refundId = refund.metadata?.paymentRefundId;
    if (!refundId) {
      this.logger.log(`refund.updated ${refund.id} sin metadata.paymentRefundId (hecho en el panel de Stripe): sin conciliar.`);
      return;
    }
    const now = new Date();
    if (refund.status === 'succeeded') {
      await this.prisma.$transaction(async (tx) => {
        const pre = await tx.paymentRefund.findUnique({ where: { id: refundId }, select: { orderId: true, creditCents: true } });
        if (pre) await this.lockOrderForCredit(tx, pre);
        const cas = await tx.paymentRefund.updateMany({
          where: { id: refundId, status: { in: ['requested', 'submitted'] } },
          data: { status: 'succeeded', stripeRefundId: refund.id, submittedAt: now, succeededAt: now, attemptStartedAt: null },
        });
        if (cas.count !== 1) return;
        await this.grantCredit(tx, await tx.paymentRefund.findUniqueOrThrow({ where: { id: refundId } }));
      });
      // BWA-94: el paso a `succeeded` es lo que dispara el AV-12 (sello `customerNotifiedAt`: una vez por reembolso; best-effort).
      await this.notifyCustomer([refundId]);
      return;
    }
    if (refund.status === 'failed' || refund.status === 'canceled') {
      const row = await this.prisma.paymentRefund.findUnique({ where: { id: refundId } });
      if (!row || row.status === 'failed' || row.status === 'succeeded') return;
      this.logger.error(`Stripe marcó ${refund.status} el reembolso ${refundId} (${refund.id}).`);
      await this.prisma.$transaction(async (tx) => {
        // §2.6i: orden único de candados antes de marcar la fila; `failedAt` bajo ellos.
        await lockMissingFailureContext(tx, row.idempotencyKey);
        const failedNow = new Date();
        const cas = await tx.paymentRefund.updateMany({
          where: { id: refundId, status: { in: ['requested', 'submitted'] } },
          data: { status: 'failed', failureCode: `stripe_${refund.status}`, failedAt: failedNow, attemptStartedAt: null },
        });
        if (cas.count !== 1) return;
        await tx.auditLog.create({
          data: {
            actorUserId: null,
            actorRole: null,
            action: 'payment_refund.failed',
            entityType: row.orderId ? 'Order' : 'ShipmentRequest',
            entityId: row.orderId ?? (row.shipmentRequestId as string),
            after: { refundId, kind: row.kind, amountCents: row.amountCents, failureCode: `stripe_${refund.status}`, stripeRefundId: refund.id },
          },
        });
        await reopenMissingOfferAfterFailure(tx, row.idempotencyKey);
        if (row.kind === 'order_full' && row.orderId) await unmarkOwedAfterFailedTotal(tx, row.orderId);
        await this.grantCreditOfRowFailedAfterFullRefund(tx, row);
      });
    }
  }

  /**
   * §2.6d (BWA-34) — red de seguridad de `payment_intent.succeeded` de un RETIRO: si llega a un retiro `cancelado` que nunca se pagó
   * (`pickingAt` nulo) o a un `solicitado` sin unidades, el retiro queda `cancelado` (⛔ nunca `picking`) y el envío se reembolsa COMPLETO,
   * una sola vez (`idempotencyKey='ship-empty-fee:<shipmentId>'`, `createMany skipDuplicates`). Devuelve `true` si el pago era de esa clase
   * (el llamador no avanza a `picking`); `false` ⇒ retiro normal.
   */
  async settleLatePaymentOfDeadShipment(shipmentId: string): Promise<boolean> {
    const created = await this.prisma.$transaction(
      async (tx) => {
        await lockShipmentWithBundles(tx, shipmentId); // §2.6i: paquete → retiro
        const row = await tx.shipmentRequest.findUnique({ where: { id: shipmentId } });
        if (!row) return null;
        let dead = row.status === 'cancelado' && row.pickingAt === null;
        if (!dead && row.status === 'solicitado') {
          const lines = await tx.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequestId: shipmentId, returnedAt: null }, select: { quantity: true, missingQty: true } });
          const units = lines.reduce((n, l) => n + l.quantity - l.missingQty, 0);
          const cards = await tx.shipmentItem.count({ where: { shipmentRequestId: shipmentId } });
          const hadLines = (await tx.shipmentVaultAccessoryLine.count({ where: { shipmentRequestId: shipmentId } })) > 0;
          if (units === 0 && cards === 0 && hadLines) {
            const cas = await tx.shipmentRequest.updateMany({ where: { id: shipmentId, status: 'solicitado' }, data: { status: 'cancelado', cancelReason: 'emptied_by_refund' } });
            dead = cas.count === 1;
          }
        }
        // 💰 §RETIRO-PAGO §7 (red de cobro): cobro de un retiro sin pagar con una carta que ya no es del cliente o cuya compra se deshizo
        // ⇒ `cancelado` + reembolso completo, nunca `picking`. Una perdida/dañada que sigue siendo suya ⛔ no reembolsa.
        if (!dead && row.status === 'solicitado' && row.orderId === null && row.userId !== null && (await withdrawalCardsVerdict(tx, shipmentId, row.userId)).purchaseUndone) {
          const cas = await tx.shipmentRequest.updateMany({ where: { id: shipmentId, status: 'solicitado' }, data: { status: 'cancelado', cancelReason: 'emptied_by_refund' } });
          dead = cas.count === 1;
          if (dead) await returnWithdrawnToCustody(tx, shipmentId, new Date());
        }
        if (!dead) return null;
        return { refundId: await ensureEmptyShipmentFeeRow(tx, row) };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
    if (!created) return false;
    if (created.refundId) await this.executeAndNotify([created.refundId], null);
    return true;
  }

  /**
   * 💰 v1.95⟨pnl-finanzas⟩ (§M4-SHIP.20 B1, candado REF-DASH-1) — concilia un reembolso hecho DIRECTO en el panel
   * de Stripe (fuera de la app): `charge.refunded`/`refund.updated` SIN `metadata.paymentRefundId`. Nace UNA fila
   * `stripe_dashboard` con el BRUTO de Stripe atribuido a mercancía y el IVA derivado de la convención CONGELADA de
   * la orden (`ivaRatePct`), ⛔ nunca del dial vivo. IDEMPOTENTE por `idempotencyKey = 'stripe-refund:'+refundId` y
   * `stripeRefundId` (ambos @unique): una SEGUNDA entrega del webhook (o el `charge.refunded` y el `refund.updated`
   * del mismo reembolso) NO duplica — `createMany({ skipDuplicates })` es `ON CONFLICT DO NOTHING`, a prueba de carrera.
   *
   *  - Con `metadata.paymentRefundId` ⇒ es un reembolso de la APP (lo concilia `onRefundUpdated`): no hace nada.
   *  - PI que NO resuelve a una `Order` conocida ⇒ solo log. La variante `ShipmentRequest` (retiro) queda DIFERIDA:
   *    esa tabla NO tiene `ivaRatePct` congelada (el comentario del schema lo prohíbe derivar — IVA-5) y el desglose
   *    money-safe del contrato nombra solo la convención de la ORDEN (ver BACKEND_NOTES §PNL-B1, señalado al arquitecto).
   */
  async reconcileStripeDashboardRefund(input: {
    refundId: string;
    amountCents: number;
    status: string | null;
    paymentIntentId: string;
    refundCreatedMs: number;
    metadata?: Record<string, string> | null;
  }): Promise<void> {
    if (input.metadata?.paymentRefundId) return; // reembolso de la app, no de panel
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
      this.logger.warn(`stripe dashboard refund ${input.refundId}: amount no válido (${input.amountCents}); sin conciliar.`);
      return;
    }
    const order = await this.prisma.order.findUnique({
      where: { stripePaymentIntentId: input.paymentIntentId },
      select: { id: true, ivaRatePct: true },
    });
    if (!order) {
      this.logger.log(
        `stripe dashboard refund ${input.refundId} (PI ${input.paymentIntentId}) no resuelve a una Order: sin conciliar (variante ShipmentRequest diferida, §M4-SHIP.20 B1).`,
      );
      return;
    }
    const c = stripeDashboardRefundComponents(input.amountCents, order.ivaRatePct);
    const at = new Date(input.refundCreatedMs);
    // succeeded ⇒ succeeded (submittedAt=succeededAt=eventTime); pending/otros ⇒ submitted; failed|canceled ⇒ failed.
    const s = input.status;
    const mapped =
      s === 'succeeded'
        ? { status: 'succeeded' as const, submittedAt: at, succeededAt: at, failedAt: null, failureCode: null }
        : s === 'failed' || s === 'canceled'
          ? { status: 'failed' as const, submittedAt: null, succeededAt: null, failedAt: at, failureCode: `stripe_${s}` }
          : { status: 'submitted' as const, submittedAt: at, succeededAt: null, failedAt: null, failureCode: null };
    const idempotencyKey = `stripe-refund:${input.refundId}`;
    await this.prisma.$transaction(async (tx) => {
      const created = await tx.paymentRefund.createMany({
        data: [
          {
            idempotencyKey,
            kind: 'stripe_dashboard',
            status: mapped.status,
            orderId: order.id,
            amountCents: c.amountCents,
            merchandiseCents: c.merchandiseCents,
            merchandiseIvaCents: c.merchandiseIvaCents,
            shippingCents: c.shippingCents,
            shippingIvaCents: c.shippingIvaCents,
            processingFeeCents: c.processingFeeCents,
            compensationCents: c.compensationCents,
            requestedByUserId: SYSTEM_REFUND_ACTOR_ID,
            requestedByRole: Role.super_admin,
            stripeRefundId: input.refundId,
            submittedAt: mapped.submittedAt,
            succeededAt: mapped.succeededAt,
            failedAt: mapped.failedAt,
            failureCode: mapped.failureCode,
          },
        ],
        skipDuplicates: true,
      });
      // `count 0` ⇒ ya existía (segunda entrega / otro evento del mismo reembolso): sin duplicar, sin bitácora extra.
      if (created.count !== 1) return;
      const row = await tx.paymentRefund.findUniqueOrThrow({ where: { idempotencyKey } });
      await tx.auditLog.create({
        data: {
          actorUserId: null,
          actorRole: null,
          action: 'payment_refund.dashboard_reconciled',
          entityType: 'Order',
          entityId: order.id,
          after: { refundId: row.id, kind: row.kind, amountCents: row.amountCents, status: row.status, stripeRefundId: input.refundId },
        },
      });
    });
  }

  // ================================================================ retry (§M4-SHIP.5)

  /**
   * `POST /admin/refunds/:id/retry` — solo `requested`; el operador no reintenta `order_full`, `case_refund` ni (v1.82,
   * §PNL.2) `item_delivered`: los tres son actos del súper-admin.
   */
  async retry(refundId: string, actor: RefundActor): Promise<PaymentRefundDTO> {
    const row = await this.prisma.paymentRefund.findUnique({ where: { id: refundId } });
    if (!row) throw BusinessException.notFound();
    if (actor.role !== 'super_admin' && SUPER_ADMIN_ONLY_RETRY_KINDS.includes(row.kind)) {
      throw BusinessException.forbidden('MONEY_OUT_FORBIDDEN', 'Only super_admin may retry this refund');
    }
    if (row.status !== 'requested') {
      throw BusinessException.conflict('REFUND_NOT_RETRYABLE', 'Refund is not retryable', { status: row.status });
    }
    const outcome = await this.executeRefund(refundId, actor);
    if (outcome.kind === 'in_progress') {
      throw BusinessException.conflict('REFUND_ATTEMPT_IN_PROGRESS', 'Another attempt is talking to Stripe', {
        attemptStartedAt: outcome.attemptStartedAt.toISOString(),
      });
    }
    if (outcome.kind === 'not_requested') {
      throw BusinessException.conflict('REFUND_NOT_RETRYABLE', 'Refund is not retryable', { status: outcome.row.status });
    }
    await this.prisma.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'payment_refund.retry',
        entityType: row.orderId ? 'Order' : 'ShipmentRequest',
        entityId: row.orderId ?? (row.shipmentRequestId as string),
        after: { refundId, status: outcome.row.status },
      },
    });
    await this.notifyCustomer([refundId]);
    return (await this.toDtos([outcome.row]))[0];
  }

  /** Post-commit del preparado / caso: ejecuta cada fila nueva y luego avisa (`AV-12`). Best-effort. */
  async executeAndNotify(refundIds: string[], actor: RefundActor | null): Promise<PaymentRefund[]> {
    const rows: PaymentRefund[] = [];
    for (const id of refundIds) {
      try {
        const o = await this.executeRefund(id, actor);
        if (o.kind === 'in_progress') this.logger.warn(`executeRefund ${id}: otro intento lo tiene; se omite.`);
        rows.push(o.kind === 'in_progress' ? await this.prisma.paymentRefund.findUniqueOrThrow({ where: { id } }) : o.row);
      } catch (e) {
        this.logger.error(`executeRefund ${id} falló: ${(e as Error).message}`);
        rows.push(await this.prisma.paymentRefund.findUniqueOrThrow({ where: { id } }));
      }
    }
    await this.notifyCustomer(refundIds);
    return rows;
  }

  // ================================================================ AV-12 / AV-3

  /**
   * `AV-12` — se RECLAMAN las filas `succeeded` sin sello y se manda UN correo (neutro, §4.5f) con las reclamadas.
   * ⛔ Nunca de una fila `requested|submitted|failed` (BWA-94): el aviso sale al pasar a `succeeded`. Post-commit, best-effort, jamás propaga.
   */
  async notifyCustomer(refundIds: string[]): Promise<void> {
    if (refundIds.length === 0) return;
    try {
      if (!this.mail) return;
      const now = new Date();
      const claimed = await this.prisma.paymentRefund.updateMany({
        where: { id: { in: refundIds }, status: 'succeeded', customerNotifiedAt: null },
        data: { customerNotifiedAt: now },
      });
      if (claimed.count === 0) return;
      const rows = await this.prisma.paymentRefund.findMany({
        where: { id: { in: refundIds }, customerNotifiedAt: now },
        include: {
          orderItem: { select: { cardSnapshot: true } },
          // 💰 v1.86⟨accesorios⟩ (§AC.10 (5)): el correo nombra el accesorio y la cantidad («Penny sleeves ×1»).
          orderAccessoryLine: { select: { kind: true, snapshot: true, deckName: true } },
          // ⭐ v1.94.1⟨sellado-display⟩ (§4.34a.2(E) escape #3) — se ensancha `originalInventoryItem` con las
          // columnas de sellado (`productType`/`sealedProductId`/`sealedProductName`/`sealedImageUrl`) para que
          // el resolutor único resuelva el nombre de un sellado y JAMÁS caiga al `card.name` del single ancla.
          replacementCase: { select: { customerUserId: true, originalInventoryItem: { select: { productType: true, sealedProductId: true, sealedProductName: true, sealedImageUrl: true, card: { select: { name: true, imageSmallUrl: true, set: { select: { name: true } } } } } } } },
          order: { select: { id: true, orderNumber: true, guestEmail: true, locale: true, userId: true, createdAt: true, paymentMethod: true } },
          shipmentRequest: { select: { id: true, userId: true } },
        },
      });
      if (rows.length === 0) return;
      // UN correo por DESTINATARIO y acto (§M4-SHIP.15.7): el `case_refund` y la `shipment_fee` del cierre de su
      // retiro van en el MISMO aviso («no pudimos reponer tu carta… y tu retiro no sale»).
      const groups = new Map<string, { recipient: { email: string; locale: string | null }; rows: typeof rows }>();
      for (const r of rows) {
        const recipient = await this.recipientOf(r);
        if (!recipient) {
          this.logger.warn(`AV-12 omitido para ${r.id}: sin destinatario`);
          continue;
        }
        const g = groups.get(recipient.email) ?? { recipient, rows: [] };
        g.rows.push(r);
        groups.set(recipient.email, g);
      }
      for (const [, { recipient, rows: group }] of groups) {
        const first = group.find((r) => r.orderId) ?? group[0];
        const key = first.orderId ?? (first.shipmentRequestId as string);
        const nothingShips = group.some((r) => r.kind === 'order_remaining' || r.kind === 'shipment_fee');
        const isCase = group.some((r) => r.kind === 'case_refund');
        // v1.82 (§PNL.2): una carta YA ENTREGADA se cuenta con su propio texto («llegó dañada» / «no llegó»).
        const isDelivered = group.every((r) => r.kind === 'item_delivered');
        const cards = group
          .filter((r) => AV12_CARD_KINDS.includes(r.kind))
          .map((r) => {
            const facts = r.orderItem ? readFrozenCardFacts(r.orderItem.cardSnapshot) : null;
            const fromCaseItem = r.replacementCase?.originalInventoryItem ?? null;
            // §4.34a.2 — para un sellado, el nombre sale del `SealedProduct` (resolutor único), NUNCA del
            // single ancla. `setName` sí sigue del set del ancla (pertenencia legítima). Forma de AV-12 sin cambio.
            const fromCaseName = fromCaseItem ? pieceDisplayIdentityOf(fromCaseItem).name : null;
            const accessory = r.orderAccessoryLine ? accessoryRefundNameOf(r.orderAccessoryLine, r.accessoryQty ?? 1, recipient.locale) : null;
            return {
              name: accessory ?? facts?.name ?? fromCaseName ?? '',
              setName: facts?.setName ?? fromCaseItem?.card?.set?.name ?? null,
              reason: r.missingReason ?? r.deliveredReason ?? null,
              amountCents: r.amountCents,
            };
          });
        const params: Av12Params = {
          reference: first.order?.orderNumber ?? first.shipmentRequestId ?? key,
          orderId: first.order?.id ?? null,
          orderNumber: first.order?.orderNumber ?? null,
          cards,
          nothingShips,
          variant: isCase ? 'case_refund' : isDelivered ? 'item_delivered' : 'item_missing',
          totalCents: group.reduce((a, r) => a + r.amountCents, 0),
          creditCents: group.reduce((a, r) => a + (r.creditCents ?? 0), 0),
          ...(first.order?.paymentMethod === 'spei' ? { viaSpei: true } : {}),
          // 🔒 v1.80.12.16 (§19.35.1): el CTA de un PEDIDO lo resuelve el MISMO cuerpo que los avisos de envío — sello ganado
          // (`customerNotifiedAt`) y destinatario presentes ⇒ registrado/reclamado `orders/<id>`, invitado token SIN rotar,
          // > 365 días sin CTA. Un retiro (sin pedido) conserva su enlace de siempre (N-8).
          ...(first.order
            ? { customerUrl: await orderMailLinkOf({ prisma: this.prisma, tokens: this.orderTokens, logger: this.logger }, first.order, recipient.locale, 'AV-12') }
            : {}),
        };
        await this.mail.send({ ...refundNoticeTemplate(params, recipient.locale), to: recipient.email });
      }
    } catch (e) {
      // D-8 (gate techlead sobre 31af0883): ⛔ el mensaje crudo (podría citar el enlace con token): solo clase y código.
      this.logger.error(`AV-12 falló (${safeErrorTag(e)})`);
    }
  }

  /** §R.5 — `guestEmail ?? User.email` de la orden; en un retiro, el dueño del retiro; en un caso, su cliente. */
  private async recipientOf(row: {
    order: { guestEmail: string | null; locale: string | null; userId: string | null } | null;
    shipmentRequest: { userId: string | null } | null;
    replacementCase: { customerUserId: string } | null;
  }): Promise<{ email: string; locale: string | null } | null> {
    if (row.order?.guestEmail) return { email: row.order.guestEmail, locale: row.order.locale };
    const userId = row.replacementCase?.customerUserId ?? row.shipmentRequest?.userId ?? row.order?.userId ?? null;
    if (!userId) return null;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, locale: true, anonymizedAt: true } });
    if (!user || user.anonymizedAt) return null;
    // v1.80.9 (D-STF-2, §M6-U.8 (a) E-4): sin correo ⇒ sin destinatario (el llamador omite con `logger.warn`).
    if (!user.email) return null;
    return { email: user.email, locale: row.order?.locale ?? user.locale };
  }

  /**
   * §9 (v1.80) regla de `AV-3`: sale SOLO si la orden tiene una fila `order_full` no fallida, o NINGUNA fila
   * del libro (reembolso hecho fuera del sistema). Con filas `item_missing`/`order_remaining` el cliente ya
   * recibió `AV-12`.
   */
  async av3Allowed(orderId: string): Promise<boolean> {
    const rows = await this.prisma.paymentRefund.findMany({ where: { orderId }, select: { kind: true, status: true } });
    if (rows.length === 0) return true;
    return rows.some((r) => r.kind === 'order_full' && r.status !== 'failed');
  }

  /** `AV-3` (con su variante `vault`, §R.3) — post-commit, best-effort. Lo manda quien escribió el sello. */
  async sendOrderRefundedNotice(orderId: string): Promise<void> {
    try {
      if (!this.mail) return;
      if (!(await this.av3Allowed(orderId))) return;
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: { orderNumber: true, totalCents: true, guestEmail: true, locale: true, userId: true, fulfillmentMode: true, paymentMethod: true },
      });
      if (!order) return;
      const recipient = order.guestEmail
        ? { email: order.guestEmail, locale: order.locale }
        : await this.prisma.user
            .findUnique({ where: { id: order.userId ?? '' }, select: { email: true, locale: true, anonymizedAt: true } })
            // v1.80.9 (D-STF-2): sin correo ⇒ sin destinatario ⇒ el `logger.warn` de abajo.
            .then((u) => (u && !u.anonymizedAt && u.email ? { email: u.email, locale: order.locale ?? u.locale } : null));
      if (!recipient) {
        this.logger.warn(`AV-3 omitido para ${orderId}: sin destinatario`);
        return;
      }
      // §CREDITO-TIENDA §8: el desglose sale del libro de crédito (incluye parciales previos y el total del panel).
      const back = await this.prisma.storeCreditEntry?.aggregate?.({ where: { orderId, kind: 'devolucion' }, _sum: { amountCents: true } });
      const creditCents = Math.min(back?._sum.amountCents ?? 0, order.totalCents);
      await this.mail.send({
        ...orderRefundedTemplate(
          { orderId, orderNumber: order.orderNumber ?? '', totalCents: order.totalCents, ...(creditCents > 0 ? { creditCents } : {}), vault: order.fulfillmentMode === 'vault', viaSpei: order.paymentMethod === 'spei' },
          recipient.locale,
        ),
        to: recipient.email,
      });
    } catch (e) {
      this.logger.error(`AV-3 falló para ${orderId}: ${(e as Error).message}`);
    }
  }

  // ================================================================ proyección

  async toDtos(rows: PaymentRefund[]): Promise<PaymentRefundDTO[]> {
    const ids = [...new Set(rows.map((r) => r.requestedByUserId))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const names = new Map(users.map((u) => [u.id, u.name.trim() === '' ? null : u.name]));
    return rows.map((r) => RefundLedgerService.toDto(r, names.get(r.requestedByUserId) ?? null));
  }

  static toDto(r: PaymentRefund, requesterName: string | null): PaymentRefundDTO {
    return {
      id: r.id,
      kind: r.kind,
      status: r.status,
      amountCents: r.amountCents,
      creditCents: r.creditCents ?? 0,
      cardCents: r.amountCents - (r.creditCents ?? 0),
      missingReason: r.missingReason,
      deliveredReason: r.deliveredReason ?? null,
      requestedAt: r.createdAt.toISOString(),
      requestedBy: { userId: r.requestedByUserId, name: requesterName, role: r.requestedByRole },
      submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
      succeededAt: r.succeededAt ? r.succeededAt.toISOString() : null,
      failedAt: r.failedAt ? r.failedAt.toISOString() : null,
      failureCode: r.failureCode,
    };
  }

  /** `summary.stuckRefunds`: `requested` con más de 10 min, o `failed`. UN cuerpo con el tablero. */
  async stuckRefundsCount(now = new Date()): Promise<number> {
    return this.prisma.paymentRefund.count({
      where: {
        OR: [
          { status: 'requested', createdAt: { lt: new Date(now.getTime() - STUCK_REFUND_AFTER_MS) } },
          { status: 'failed' },
        ],
      },
    });
  }
}

/**
 * 💰 v1.86⟨accesorios⟩ (§AC.10 (5)) — el nombre que AV-12 pinta para una fila de accesorio: «Penny sleeves ×1»; el
 * paquete, «Paquete de energías — <deck> ×1». La plantilla no cambia (pinta `cards[].name`).
 */
function accessoryRefundNameOf(line: { kind: string; snapshot: unknown; deckName: string | null }, qty: number, locale: string | null): string {
  if (line.kind === 'energy_bundle') return `${locale === 'en' ? 'Energy bundle' : 'Paquete de energías'} — ${line.deckName ?? ''} ×${qty}`;
  const snap = (line.snapshot ?? {}) as { name?: unknown };
  return `${typeof snap.name === 'string' ? snap.name : ''} ×${qty}`;
}
