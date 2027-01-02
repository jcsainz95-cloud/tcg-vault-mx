import { notifyStockChange } from '../pricing/stock-change';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { MovementReason, Order, OrderItem, Prisma } from '@prisma/client';
import Stripe from 'stripe';
import { SpeiService } from './spei/spei.service';
import { CardShowStripePort, routeCardShowStripeEvent } from '../card-show/card-show-stripe.port';
import { LAK_PICKUP, pickupWhatsappUrl } from '../orders/lak-pickup';
import { PrismaService } from '../../prisma/prisma.service';
import { StripeService } from './stripe.service';
import { GuestOrderMailService } from '../orders/guest-order-mail.service';
import { AuditService } from '../audit/audit.service';
import { readFrozenCardFacts } from '../orders/order-item-card';
import { FailureInfo, failureFromPaymentError } from '../orders/order-failure';
import { clearReservation, failPendingOrder, releaseReservationData, reservationGuard } from '../orders/reservation';
import { SettleLineContext, SettleRecord, anomaliesOf, releaseSupersededLeftovers, settleLineOrReplace } from './settle-line';
import { SettleReconciliationService } from './settle-reconciliation.service';
import { AccessorySettleAnomaly, releaseAccessoryReservations, settleAccessories } from '../orders/accessory-stock';
import { createVaultAccessoryItems, lockShipmentWithBundles, lockVaultOrderContext, restockVaultCustody, returnWithdrawnToCustody } from '../orders/vault-accessory-stock';
import { ACCESSORY_LINE_READ_INCLUDE, accessoryMailLinesOf } from '../orders/accessory-lines-view';
import { PRICE_CONVENTION_OF_NEW_ROWS, FEE_CONVENTION_OF_NEW_ROWS } from '../../common/money';
import { consumeOrderRedemption, orderDiscountOf } from '../discounts/redemption';
import { CHARGE_REFUNDED_SOURCE_STATUSES, SETTLEABLE_ORDER_STATUSES, isSettleableOrderStatus } from './settleable-order-statuses';
import { OUTBOUND_ONLY } from '../shipments/label-subject';
// v1.74 (§R.3) — `AV-2` (pedido liquidado, al REGISTRADO) y `AV-3` (reembolso total). Plantillas
// LOCALES a `orders` (dueño del hecho); el puerto se inyecta `@Optional()` y el envío es best-effort.
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { OrderMailDiscount, orderRefundedTemplate, orderSettledTemplate } from '../orders/mail/order-notice.templates';
import { FullRefundService } from './refunds/full-refund.service';
import { afterAutoCloseVia, cancelProviderLabelIfAny } from '../shipments/label-auto-close';
import { ModuleRef } from '@nestjs/core';
import { RefundLedgerService } from './refunds/refund-ledger.service';
import { WishlistService } from '../wishlist/wishlist.service';
import { currentPiecesOf, resolveOriginsBatch } from './refunds/origin';
// v1.102⟨mkt-fase2⟩ (API_CONTRACT §MKT.H.6): encolado de la compra para GA4 MP / Meta CAPI, POST-COMMIT y best-effort.
import { MeasurementService } from '../measurement/measurement.service';
import { BusinessException } from '../../common/business.exception';
import { cardChargeCents, isCreditCoveredPending, storeCreditSplitOf } from '../../common/store-credit';
import { StoreCreditService, storeCreditKeys } from '../store-credit/store-credit.service';
import { CHARGE_FULLY_REFUNDED_ACTION, refundCreditContext } from './refunds/refund-credit';

/** §CREDITO-TIENDA §2.1: el pago tardío no encontró saldo para reapartar ⇒ rollback del settle. */
class LateCreditShortfall extends Error {}
const LATE_NO_CREDIT_ACTION = 'order.late_nocredit_refunded';

/**
 * PaymentsService — Manejo idempotente de webhooks Stripe. ARCHITECTURE §3.3, §4.3.
 * Transiciones transaccionales de titularidad (pending→settled) y reversión por
 * contracargo, con InventoryMovement. Idempotencia por event.id (ProcessedStripeEvent).
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    // v1.21-guest-checkout: correo + enlace tokenizado al liquidar un pedido de invitado.
    private readonly guestMail: GuestOrderMailService,
    // B3 (v1.21.2): las anomalías de inventario al liquidar quedan en la bitácora, no solo en logs.
    private readonly audit: AuditService,
    // v1.74 (§R): `@Optional()` — los tests unitarios construyen este servicio a mano, y sobre todo:
    // ⛔ **un fallo de correo NUNCA puede hacer que el webhook de Stripe responda != 2xx** (un 5xx
    // haría que Stripe reintentara un settle ya aplicado). Candado `C-AV-10`.
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
    // ⭐ v1.80 (§M4-SHIP.7/.17.2/.18): el cierre por reembolso total y el libro. `@Optional()` por el mismo
    // motivo que el correo: los tests unitarios legacy construyen este servicio a mano.
    @Optional() private readonly fullRefund?: FullRefundService,
    @Optional() private readonly ledger?: RefundLedgerService,
    // 💰 v1.81 (§M4-SHIP.19.8): el post-commit de la cancelación automática de la guía (por token; ⛔ ciclo de módulos).
    @Optional() private readonly moduleRef?: ModuleRef,
    // rev v1.87⟨wishlist⟩ (API_CONTRACT §WSH.5 «Se quita sola al pagar», 816): `@Optional()` por los tests unitarios que
    // construyen este servicio a mano. Se llama POST-COMMIT y best-effort (⛔ jamás tumba el webhook).
    @Optional() private readonly wishlist?: WishlistService,
    // v1.102⟨mkt-fase2⟩ (§MKT.H.6): `@Optional()` por los tests que construyen este servicio a mano. Se llama POST-COMMIT,
    // después de `notifyOrderSettled`, y ⛔ jamás tumba ni cambia el webhook (C-B2).
    @Optional() private readonly measurement?: MeasurementService,
    // §CREDITO-TIENDA: consumir / reapartar / devolver el apartado. `@Optional()` por los unitarios; sin él, una orden con
    // crédito falla en voz alta (`requireCredit`).
    @Optional() private readonly storeCredit?: StoreCreditService,
    // §BOVEDA-COBRADA-SIN-PIEZAS: lo que va POST-COMMIT de la liquidación con anomalías (cancelar el PI de la orden sustituida,
    // aviso al operador/dueño). `@Optional()` por los tests unitarios que construyen este servicio a mano.
    @Optional() private readonly reconcile?: SettleReconciliationService,
    // §SPEI (API_CONTRACT_LAK_SPEI §B.2): parciales, saldo del cliente y devoluciones. Al final y `@Optional()` (listas posicionales de los specs).
    @Optional() private readonly spei?: SpeiService,
    // §CARDSHOW-BOLETOS §6: puerto hacia `card-show/`. Al final y `@Optional()` (listas posicionales de los specs).
    @Optional() private readonly cardShow?: CardShowStripePort,
  ) {}

  /**
   * v1.102⟨mkt-fase2⟩ (API_CONTRACT §MKT.H.6, C-B2) — encola la compra para medición. ⛔ Fuera de toda `$transaction`,
   * después del CAS de liquidación (solo lo llama el ganador) y del aviso. Un fallo se registra SIN mensaje (podría
   * citar valores) y ⛔ no propaga: un 5xx haría que Stripe reintentara un settle ya aplicado.
   */
  private async enqueuePurchaseMeasurement(orderId: string): Promise<void> {
    if (!this.measurement) return;
    try {
      await this.measurement.enqueuePurchase(orderId);
    } catch {
      this.logger.warn(`measurement: compra ${orderId} no encolada (best-effort)`);
    }
  }

  /**
   * rev v1.87⟨wishlist⟩ (§WSH.5, 816) — tras el commit de **las dos** liquidaciones: el deseo cumplido desaparece. Best-effort:
   * un fallo se loguea y ⛔ no propaga (un 5xx haría que Stripe reintentara un settle ya aplicado). Invitado ⇒ nada.
   */
  private async consumeWishlist(orderId: string): Promise<void> {
    if (!this.wishlist) return;
    try {
      await this.wishlist.consumeForSettledOrder(orderId);
    } catch (e) {
      this.logger.error(`wishlist: no se pudieron quitar los deseos cumplidos del pedido ${orderId}: ${(e as Error).message}`);
    }
  }

  /**
   * ⭐ **§R — el envoltorio best-effort de los dos avisos de pedido.** Post-commit, nunca propaga, y
   * ⛔ **nunca loguea el correo del destinatario**. Mismo régimen que `GuestOrderMailService`, que es
   * el precedente vivo: *«un 5xx haría que Stripe reintentara un settle ya aplicado»*.
   */
  private async safeNotify(
    orderId: string,
    build: () => Promise<{ to: string; subject: string; html: string; text: string } | null>,
  ): Promise<void> {
    try {
      if (!this.mail) {
        this.logger.warn(`order notice mail skipped for ${orderId}: MAIL_PORT unavailable`);
        return;
      }
      // ⚠️⚠️ **LA RESOLUCIÓN DEL DESTINATARIO VA DENTRO DEL `try`, Y NO ES DETALLE.** Resolverla
      // fuera dejaba una consulta a la BD en el camino del webhook **sin red**: un fallo suyo
      // propagaba, el webhook respondía != 2xx y **Stripe reintentaba un settle ya aplicado**. Es
      // exactamente lo que `C-AV-10` mide, y se descubrió porque dos specs con un mock sin
      // `prisma.user` se pusieron rojos — *el mock incompleto era el canario del fallo real*.
      const msg = await build();
      if (!msg) return;
      await this.mail.send(msg);
    } catch (e) {
      this.logger.error(
        `order notice mail failed for ${orderId}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /**
   * ⭐⭐ **`AV-2` — LA NEGACIÓN EXACTA DEL `if (!order.guestEmail) return null`** (§R.5, criterio 200).
   *
   * Se manda **si y solo si** `guestEmail == null` **y** `userId != null`. Las dos mitades importan:
   * la primera garantiza que **ningún pedido reciba dos confirmaciones** (criterio **206**, que falla
   * por exceso); la segunda, que no se intente escribir a un pedido sin dueño.
   * ⛔ **Y no se le escribe a una cuenta anonimizada** (§R.5.a).
   * **Una sola vez, sin columna:** el early-return por estado no liquidable del settle ⇒ un
   * reintento SECUENCIAL no duplica; ⭐ v1.79.4: bajo CONCURRENCIA lo garantiza el CAS del settle
   * (`order.updateMany` con `status: { in: SETTLEABLE_ORDER_STATUSES }` en el `WHERE`, v1.80) — el
   * perdedor no llega aquí; y un `succeeded` tardío sobre `refunded`/`chargeback` tampoco (early-return).
   */
  private async notifyOrderSettled(order: Order & { items: OrderItem[] }): Promise<void> {
    if (order.guestEmail || !order.userId) return;
    await this.safeNotify(order.id, async () => {
      const user = await this.prisma.user.findUnique({
        where: { id: order.userId as string },
        select: { email: true, locale: true, anonymizedAt: true },
      });
      if (!user?.email || user.anonymizedAt) {
        this.logger.warn(`order notice mail skipped for ${order.id}: no recipient email`);
        return null;
      }
      return {
        // ⛔ La plantilla recibe CAMPOS SUELTOS, jamás la fila: `Order.ivaTransferPct` es una
        // columna, y un correo que renderizara «la orden» lo filtraría solo (criterio 209).
        ...orderSettledTemplate(
          {
            orderNumber: order.orderNumber ?? '',
            orderId: order.id,
            items: order.items.map((oi) => {
              const snap = readFrozenCardFacts(oi.cardSnapshot);
              return {
                // §4.34a.2 — `snap.name` ya es el del SealedProduct para un sellado (el acta lo
                // congela resuelto). `productType` deja omitir el `#número` del ancla.
                name: snap.name ?? '',
                setName: snap.setName ?? '',
                number: snap.number ?? '',
                productType: snap.productType ?? 'raw',
                // v1.116⟨ids⟩ (§IDS.5): la versión CONGELADA en la línea (no la de la pieza).
                version: { language: oi.language, stampType: oi.stampType, stampLabel: oi.stampLabel, finish: oi.finish, patternCode: oi.patternCode, patternLabel: oi.patternLabel },
              };
            }),
            totalCents: order.totalCents,
            storeCredit: storeCreditSplitOf(order),
            // 💰 v1.110.1 (§DSC.6, 914): best-effort — un fallo al leer el código deja el correo sin la línea, ⛔ sin correo no.
            discount: await this.mailDiscountOf(order).catch(() => null),
          },
          order.locale ?? user.locale,
        ),
        to: user.email,
      };
    });
  }

  /**
   * 💰 v1.110.1 (§DSC.6, 914) — `{ code, discountCents, shippingWaivedCents }` de la orden para los correos de confirmación,
   * del MISMO lector que `GET /orders/:id` (`orderDiscountOf`, TL-DSC-4). Sin código ⇒ `null` ⇒ el correo de hoy (I-1).
   */
  private async mailDiscountOf(order: { id: string; subtotalCents: number; discountCents?: number; shippingWaivedCents?: number }): Promise<OrderMailDiscount | null> {
    const d = await orderDiscountOf(this.prisma, order);
    return d ? { code: d.code, discountCents: d.discountCents, shippingWaivedCents: d.shippingWaivedCents } : null;
  }

  verifyAndParse(payload: Buffer, signature: string): Stripe.Event {
    return this.stripe.constructEvent(payload, signature);
  }

  /**
   * Punto de entrada del webhook. Idempotente por event.id.
   *
   * Idempotencia ATÓMICA (fix QA #2): se intenta `create` del registro PRIMERO y se
   * usa la violación de unique (P2002) como guardia de "ya procesado". Así, dos
   * entregas concurrentes del mismo event.id no pueden doble-procesar (solo una gana
   * el insert; la otra ve P2002 y hace no-op).
   *
   * "Procesado SOLO tras éxito" (fix QA #1): si el handler lanza, se BORRA el registro
   * de idempotencia y se RE-LANZA la excepción. El controller responde != 2xx y Stripe
   * reintenta; el evento NO queda marcado como procesado. Los eventos ya procesados o
   * no manejados retornan normalmente (el controller responde 200).
   */
  async handleEvent(event: Stripe.Event): Promise<void> {
    // Guardia de idempotencia atómica: intenta reservar el event.id.
    try {
      await this.prisma.processedStripeEvent.create({
        data: { id: event.id, type: event.type },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        this.logger.debug(`Stripe event ${event.id} ya procesado/en curso; ignorado.`);
        return;
      }
      throw e;
    }

    try {
      // §CARDSHOW-BOLETOS §6: único desvío — lo del Card Show lo atiende `card-show/` y la tienda no lo ve.
      if (await routeCardShowStripeEvent(this.cardShow, event)) return;
      switch (event.type as string) {
        case 'payment_intent.succeeded':
          await this.onPaymentSucceeded(event.data.object as Stripe.PaymentIntent);
          break;
        case 'payment_intent.payment_failed':
          {
            const pi = event.data.object as Stripe.PaymentIntent;
            await this.onPaymentFailed(pi.id, pi.last_payment_error);
          }
          break;
        // B5: PaymentIntent cancelado → libera la reserva (igual que un fallo de pago).
        case 'payment_intent.canceled':
          await this.onPaymentCanceled((event.data.object as Stripe.PaymentIntent).id);
          break;
        // §SPEI (B.2): `requires_action` solo registro; `processing` no se espera en SPEI (si llega, inocuo: ni paga ni libera).
        case 'payment_intent.requires_action':
        case 'payment_intent.processing':
          this.logger.debug(`Stripe ${event.type}: solo registro (no paga ni libera).`);
          break;
        // §SPEI regla 8: pago parcial (guarda lo recibido, 1 correo por monto; ni libera ni extiende la reserva).
        case 'payment_intent.partially_funded':
          await this.spei?.onPartiallyFunded(event.data.object as Stripe.PaymentIntent);
          break;
        // §SPEI regla 9: saldo del Customer (excedente / dinero tardío / huérfano). ⛔ Estos eventos NUNCA pagan pedidos.
        case 'customer_cash_balance_transaction.created':
          await this.spei?.onCashBalanceTransaction(event.data.object as unknown as { id?: string; type?: string; customer?: string | null; net_amount?: number });
          break;
        case 'cash_balance.funds_available':
          await this.spei?.onFundsAvailable(event.data.object as unknown as { customer?: string | null }, event.id);
          break;
        case 'charge.refunded':
          await this.onChargeRefunded(event.data.object as Stripe.Charge);
          break;
        // ⭐ v1.80 (§9): concilia UNA fila del libro por `metadata.paymentRefundId` (mismo manejador).
        // §SPEI (B.2): `refund.created|failed` también (las devoluciones de saldo no tienen cargo, así que no hay `charge.*`).
        case 'charge.refund.updated':
        case 'refund.created':
        case 'refund.updated':
        case 'refund.failed':
          await this.onRefundUpdated(event.data.object as Stripe.Refund);
          break;
        case 'charge.dispute.created':
          await this.onChargeDispute(event.data.object as Stripe.Dispute);
          break;
        // M1/Fix 5: cierre de disputa (ganamos/perdimos) → estado terminal.
        case 'charge.dispute.closed':
          await this.onChargeDisputeClosed(event.data.object as Stripe.Dispute);
          break;
        case 'charge.dispute.funds_reinstated':
          // Fondos reinstalados = ganamos la disputa.
          await this.onChargeDisputeClosed(event.data.object as Stripe.Dispute, 'won');
          break;
        default:
          this.logger.debug(`Evento no manejado: ${event.type}`);
      }
    } catch (e) {
      // El handler falló (p. ej. DB transitoria): revierte la marca de idempotencia
      // para que Stripe pueda reintegrar el evento en un reintento, y propaga el error.
      // Si el borrado TAMBIÉN falla, la marca se queda y el reintento de Stripe se ignorará como «ya
      // procesado»: el evento (p. ej. un contracargo) se perdería. No cambia la semántica (se sigue
      // propagando el error ORIGINAL), pero ya no es silencioso. SEC-VLT-DL · docs/TECH_DEBT.md.
      await this.prisma.processedStripeEvent
        .delete({ where: { id: event.id } })
        .catch((delErr: unknown) =>
          this.logger.error(
            `Stripe event ${event.id} (${event.type}): el handler falló y NO se pudo revertir su marca ` +
              `de idempotencia (${(delErr as Error)?.message ?? String(delErr)}). El reintento de Stripe se ` +
              'ignorará como ya procesado: requiere reproceso manual.',
          ),
        );
      throw e;
    }
  }

  /** payment_intent.succeeded → Order settled + items settled; o liquida envío → picking. */
  async onPaymentSucceeded(pi: Stripe.PaymentIntent): Promise<void> {
    const paymentIntentId = pi.id;
    const order = await this.prisma.order.findUnique({
      where: { stripePaymentIntentId: paymentIntentId },
      // 💰 v1.86⟨accesorios⟩: los ids de sus renglones de accesorio (nacen en la sesión, antes del pago ⇒ esta lectura los
      // ve todos). Decide si el settle toca existencias de accesorios.
      include: { items: true, accessoryLines: { select: { id: true } } },
    });
    if (order) {
      // ⭐⭐ v1.80 (§M4-VAULT.2-bis.2, `SEC-SETTLE-LATE`) — early-return = NEGACIÓN EXACTA del CAS de abajo
      // (misma constante `SETTLEABLE_ORDER_STATUSES`, ⛔ nunca dos listas). Solo `pending`/`failed` se
      // liquidan. `settled` = reentrega (silencio). `refunded`/`chargeback` = hechos POSTERIORES a un
      // cobro ⇒ este `succeeded` es viejo: `200`, ⛔ cero escrituras, ⛔ cero avisos, ⛔ cero `audit.log`;
      // la única huella es este `warn`. ÚNICA EXCEPCIÓN (v1.110.2, §M4-VAULT.2-bis.2): con código de descuento
      // (⇔ la orden tiene `DiscountRedemption`, v1.112.1; ⛔ no por importes, I-7) se consume el uso (`reserved|released ⇒
      // consumed`) y, si venía de `released`, se escribe además la fila `discount.redemption.late_consumed`
      // (ver bloque de abajo); ⛔ ni orden, ni piezas, ni avisos. Va ANTES de H1 (un tardío no es un descuadre). El marcador
      // `ProcessedStripeEvent` de este event.id queda: reintentarlo nunca aplicaría. Bajo carrera decide
      // el CAS; esto es el atajo secuencial (ahorra `getCardDetails` y el ruido de H1).
      if (!isSettleableOrderStatus(order.status)) {
        if (order.status === 'refunded' || order.status === 'chargeback') {
          this.logger.warn(
            `SEC-SETTLE-LATE: payment_intent.succeeded ignorado — orden ${order.orderNumber ?? order.id} ` +
              `en ${order.status} (PI ${pi.id})`,
          );
          // 💰 v1.110.1 (§DSC.5 «Un PI que cobró acaba consumed», DCO-B5): el `charge.refunded` que llegó ANTES dejó la orden
          // `refunded` con su uso `reserved` (ni libera ni consume). Este `succeeded` prueba el cobro ⇒ el uso se consume. Son
          // las ÚNICAS escrituras de esta rama: la fila del uso y, si venía de `released` (`used.late`), la fila de auditoría
          // `discount.redemption.late_consumed` (post-commit, best-effort) (⛔ ni orden, ni piezas, ni avisos).
          // v1.112.1 (§M4-VAULT.2-bis.2, I-7): «tiene código» lo dice SOLO su `DiscountRedemption` (`consumeOrderRedemption`
          // la busca por `orderId`; sin fila ⇒ cero escrituras), ⛔ nunca `discountCents`/`shippingWaivedCents`. Sin `tx`: la
          // única escritura es el `updateMany` con CAS sobre el estado leído (atómico por sí solo).
          const used = await consumeOrderRedemption(this.prisma, order.id, new Date());
          if (used.late) await this.auditLateDiscount(order.id);
        }
        return;
      }
      // H1 (money-safety) — DEFENSA EN PROFUNDIDAD antes de liquidar: el monto y la moneda del
      // PaymentIntent DEBEN coincidir con lo que la orden cobró (`totalCents`, en MXN). Aunque el
      // PaymentIntent lo crea el servidor (`attachPaymentIntent`, importe derivado del breakdown),
      // liquidar por un evento cuyo monto/`currency` no cuadra abriría un descuadre de dinero.
      // Se valida `amount_received` (lo efectivamente CAPTURADO en un PI `succeeded`) con fallback
      // a `amount` (lo solicitado): con captura parcial, `amount` seguiría cuadrando aunque entrara
      // menos dinero. El fallback es `??` a propósito: un `amount_received` de 0 NO cae a `amount`.
      // Stripe manda `currency` en minúsculas. NO se liquida si discrepa; se AUDITA y se retorna
      // 200 (el marcador de idempotencia queda: un evento que siempre discrepará no debe reintentar).
      // §CREDITO-TIENDA §2: Stripe cobra `total − crédito aplicado`.
      const expectedCents = cardChargeCents(order);
      const receivedCents = pi.amount_received ?? pi.amount;
      if (receivedCents !== expectedCents || pi.currency !== 'mxn') {
        this.logger.error(
          `H1: descuadre monto/moneda al liquidar el pedido ${order.orderNumber ?? order.id} ` +
            `(${order.id}): esperado ${expectedCents} mxn, recibido ${receivedCents} ${pi.currency}. ` +
            'NO se liquida.',
        );
        await this.audit
          .log({
            actorUserId: null,
            actorRole: null,
            action: 'order.settle_amount_mismatch',
            entityType: 'Order',
            entityId: order.id,
            after: {
              expectedCents,
              receivedCents,
              expectedCurrency: 'mxn',
              receivedCurrency: pi.currency,
            },
          })
          .catch((e: unknown) =>
            this.logger.error(`No se pudo auditar el descuadre de settle: ${(e as Error).message}`),
          );
        return;
      }
      await this.settlePaidOrder(order);
      return;
    }
    // ¿Es el pago de un envío? Avanza a picking.
    const shipment = await this.prisma.shipmentRequest.findUnique({
      where: { stripePaymentIntentId: paymentIntentId },
    });
    // 💰 §2.6d (BWA-34): un pago a un retiro cancelado o vacío ⇒ queda `cancelado` y el envío se reembolsa completo (⛔ nunca `picking`).
    if (shipment && this.ledger && (await this.ledger.settleLatePaymentOfDeadShipment(shipment.id))) return;
    if (shipment && shipment.status === 'solicitado') {
      // ⭐⭐ `REL-B/REL-C` — precondición EN EL `WHERE`, no en el `if` de arriba. Éste era el ÚNICO
      // escritor del sistema capaz de **retroceder** el estado de un envío: el `if` decide sobre una
      // lectura sin candado, así que un operador que avanzara `solicitado → picking → guia →
      // enviado` mientras el webhook viajaba dejaba que esta escritura devolviera la fila a
      // `picking` — reabriendo el camino a `enviado` y con él **un segundo `AV-5`**. La monotonía
      // del grafo es la premisa de que `AV-5`/`AV-6` no necesiten columna de sello
      // (`shipments.service.ts#claimAndNotify`), así que este `WHERE` es parte de ese candado.
      const moved = await this.prisma.shipmentRequest.updateMany({
        where: { id: shipment.id, status: 'solicitado' },
        data: { status: 'picking', pickingAt: new Date() },
      });
      // 💰 §2.6d(a) TOCTOU: si el reembolso total ganó entre la comprobación y el CAS, el retiro quedó `cancelado` SIN `pickingAt`
      // y este pago nunca se devolvió: se vuelve a comprobar (misma llave `ship-empty-fee:<id>`, idempotente).
      if (moved.count === 0 && this.ledger) {
        await this.ledger.settleLatePaymentOfDeadShipment(shipment.id);
        return;
      }
      await this.captureStripeFee('shipment', shipment.id, shipment.stripePaymentIntentId);
    }
  }

  /**
   * §CREDITO-TIENDA §2.1 — EL cuerpo de liquidación de una orden pagada, único para el webhook y para la compra 100 % con
   * crédito (sesión, barrido): bóveda, envío directo, correos, medición y lista de deseos. Idempotente por el CAS del settle.
   * Si el pago llegó tarde y el crédito ya no alcanza, nada se liquida y la parte de tarjeta se devuelve sola.
   */
  async settlePaidOrder(order: Order & { items: OrderItem[]; accessoryLines: { id: string }[] }): Promise<void> {
    try {
      // v1.21-guest-checkout: SEGUNDA RUTA DE FULFILLMENT. Un pedido `direct_ship` NO deposita en
      // bóveda (el invitado no tiene): sus piezas siguen siendo de la plataforma y avanzan por
      // `status` hasta salir por la puerta. ARCHITECTURE §4.21c.
      if (order.fulfillmentMode === 'direct_ship') await this.settleDirectShipOrder(order);
      else await this.settleVaultOrder(order);
    } catch (e) {
      if (!(e instanceof LateCreditShortfall)) throw e;
      await this.refundLateWithoutCredit(order);
    }
  }

  /** §CREDITO-TIENDA §2.1/§2.2 — liquida por id una orden `pending` pagada 100 % con crédito (sin PaymentIntent). */
  async settleCreditCoveredOrder(orderId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true, accessoryLines: { select: { id: true } } },
    });
    if (!order || !isCreditCoveredPending(order)) return;
    await this.settlePaidOrder(order);
  }

  private requireCredit(): StoreCreditService {
    if (!this.storeCredit) throw new Error('StoreCreditService no inyectado: una orden con crédito no se puede liquidar sin él');
    return this.storeCredit;
  }

  /** §2.1 «Consumir»: `released` ⇒ pago tardío: reaparta (CAS) y consume; sin saldo ⇒ `LateCreditShortfall` (rollback). */
  private async consumeStoreCredit(tx: Prisma.TransactionClient, order: Order): Promise<void> {
    if (!(order.creditAppliedCents > 0)) return;
    const credit = this.requireCredit();
    const res = await credit.consume(tx, { orderId: order.id });
    if (res.status === 'no_hold') throw new Error(`store-credit: la orden ${order.id} lleva crédito y no tiene apartado`);
    if (res.status !== 'released') return;
    // Si ya se devolvió la tarjeta por falta de saldo, esta orden no se liquida nunca (aunque luego haya saldo).
    const refunded = await tx.auditLog.findFirst({ where: { action: LATE_NO_CREDIT_ACTION, entityId: order.id }, select: { id: true } });
    if (refunded) throw new LateCreditShortfall();
    try {
      await credit.rehold(tx, { orderId: order.id });
    } catch (e) {
      if (e instanceof BusinessException) throw new LateCreditShortfall();
      throw e;
    }
    await credit.consume(tx, { orderId: order.id });
  }

  /** §2.1 — pago tardío sin saldo: la orden sigue `failed` y TODA la parte de tarjeta se devuelve (llave `late-nocredit:`). */
  private async refundLateWithoutCredit(order: Order): Promise<void> {
    const cardCents = cardChargeCents(order);
    this.logger.error(`store-credit: pago tardío sin crédito en ${order.orderNumber ?? order.id}; NO se liquida y se devuelven ${cardCents}c a la tarjeta`);
    if (cardCents <= 0 || !order.stripePaymentIntentId) return;
    try {
      await this.stripe.createRefund({
        paymentIntentId: order.stripePaymentIntentId,
        amountCents: cardCents,
        idempotencyKey: `late-nocredit:${order.id}`,
        metadata: { orderId: order.id, kind: 'late_nocredit' },
      });
    } catch (e) {
      // Ya devuelto (la memoria de idempotencia de Stripe caducó): es el estado que se buscaba. Lo demás se reintenta.
      if ((e as { code?: string }).code !== 'charge_already_refunded') throw e;
    }
    await this.audit.log({ actorUserId: null, actorRole: null, action: LATE_NO_CREDIT_ACTION, entityType: 'Order', entityId: order.id, after: { cardCents } });
  }

  /**
   * §CREDITO-TIENDA §2.1/§4 — `charge.refunded` TOTAL, en su tx: orden sin liquidar ⇒ libera el apartado; consumido ⇒ vuelve
   * `K − C` (llave `order-refunded:`). `C` = lo ya abonado más lo comprometido en filas vivas aún sin abonar.
   * ⛔ Un contracargo no devuelve crédito.
   */
  private async returnCreditOnFullRefund(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
    const [row] = await tx.$queryRaw<{ userId: string | null; status: string; creditAppliedCents: number }[]>`
      SELECT "userId", status::text AS status, "creditAppliedCents" FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    if (!row?.userId || !(row.creditAppliedCents > 0) || row.status === 'chargeback') return;
    const hold = await tx.storeCreditHold.findUnique({ where: { orderId } });
    if (!hold) return;
    const credit = this.requireCredit();
    if (hold.status === 'reserved') {
      await credit.release(tx, { orderId });
      return;
    }
    if (hold.status !== 'consumed') return;
    // (b): deja dicho que Stripe ya devolvió todo el cargo (bajo el candado de `Order`): una fila que falle DESPUÉS abona su parte.
    const marked = await tx.auditLog.findFirst({ where: { action: CHARGE_FULLY_REFUNDED_ACTION, entityId: orderId }, select: { id: true } });
    if (!marked) {
      await tx.auditLog.create({ data: { actorUserId: null, actorRole: null, action: CHARGE_FULLY_REFUNDED_ACTION, entityType: 'Order', entityId: orderId } });
    }
    // `C` (`priorCreditCents`) ya cuenta lo abonado (incluida la llave `order-refunded:`) y lo de las filas vivas.
    const ctx = await refundCreditContext(tx, orderId);
    const remaining = ctx ? ctx.creditConsumedCents - ctx.priorCreditCents : 0;
    if (remaining <= 0) return;
    await credit.refund(tx, { userId: row.userId, orderId, amountCents: remaining, idempotencyKey: storeCreditKeys.orderRefunded(orderId) });
  }

  private async settleVaultOrder(order: Order & { items: OrderItem[]; accessoryLines: { id: string }[] }): Promise<void> {
    // §BOVEDA-COBRADA-SIN-PIEZAS: cada línea pasa por `settleLineOrReplace` (misma función que `direct_ship`): reservada por esta
    // orden ⇒ como siempre; libre ⇒ se asigna; reservada por otra orden del mismo usuario ⇒ se transfiere; no disponible ⇒ copia
    // equivalente; sin copia ⇒ «requiere atención». ⛔ Nunca «liquidada normal» sin pieza.
    const records: SettleRecord[] = [];
    const supersededOrderIds: string[] = [];
    // 💰 §BOVEDA-WA-ACC (2.2/2.9): anomalías de los renglones de accesorio de una compra a bóveda (se auditan FUERA de la tx).
    const vaultAccessoryAnomalies: AccessorySettleAnomaly[] = [];
    // v1.79 (M-59, §M4-VAULT.2-bis): UN instante para UN hecho — `Order.settledAt` y
    // `VaultPlacement.createdAt` son el mismo valor, escrito explícitamente en las dos filas.
    const now = new Date();
    let lateDiscount = false;
    const settled = await this.settleTx(async (tx) => {
      records.length = 0;
      supersededOrderIds.length = 0;
      vaultAccessoryAnomalies.length = 0;
      // ⭐⭐ v1.79.4 (§M4-VAULT.2-bis.1) — el settle es un CAS: el estado va en el `WHERE` (`REL-B`) y
      // es la PRIMERA escritura de la tx. El early-return de arriba lee FUERA de la tx: dos entregas
      // `succeeded` concurrentes (event.id distintos) lo pasan las dos; la segunda espera aquí el
      // candado de fila de la primera y, bajo READ COMMITTED, Postgres RE-EVALÚA el `WHERE` sobre la
      // versión confirmada ⇒ `settled` ⇒ 0 filas. `updateMany` y no `update`: sin fila, `update` lanza
      // `P2025` ⇒ 500 ⇒ Stripe reintentaría un settle ya aplicado. El predicado es la negación
      // EXACTA del early-return. ⭐⭐ v1.80 (§M4-VAULT.2-bis.2): el predicado es la lista CERRADA
      // `SETTLEABLE_ORDER_STATUSES` (`pending`/`failed`) — un contracargo o reembolso confirmado mientras
      // esta entrega esperaba el candado ⇒ 0 filas ⇒ perdedor (prueba SL-4).
      const won = await tx.order.updateMany({
        where: { id: order.id, status: { in: [...SETTLEABLE_ORDER_STATUSES] } },
        data: { status: 'settled', settledAt: now, ...(isCreditCoveredPending(order) ? { stripeFeeCents: 0 } : {}) },
      });
      if (won.count === 0) return false; // perdedor: ⛔ nada más en esta tx
      // §CREDITO-TIENDA §2.1: el apartado se consume en ESTA tx (un pago tardío lo reaparta, o revierte todo).
      await this.consumeStoreCredit(tx, order);
      // 💰 v1.110⟨descuentos⟩ (§DSC.5 «Consumir»): el uso del código se consume en ESTA tx, tras ganar el CAS.
      lateDiscount = (await consumeOrderRedemption(tx, order.id, now)).late;
      const ctx: SettleLineContext = {
        tx,
        order: { id: order.id, userId: order.userId, orderNumber: order.orderNumber },
        mode: 'vault',
        now,
        allowReplace: true,
        source: 'settle',
        failedHere: new Set<string>(),
      };
      const lines: { orderItemId: string; inventoryItemId: string }[] = [];
      for (const oi of order.items) {
        const res = await settleLineOrReplace(ctx, oi);
        records.push({ orderItemId: oi.id, inventoryItemId: res.inventoryItemId, outcome: res.outcome, changed: res.changed });
        if (res.outcome.kind !== 'attention') lines.push({ orderItemId: oi.id, inventoryItemId: res.inventoryItemId });
      }
      await releaseSupersededLeftovers(tx, ctx.failedHere);
      supersededOrderIds.push(...ctx.failedHere);
      const anomalies = anomaliesOf(records);
      if (anomalies.length > 0) {
        await tx.auditLog.create({
          data: { actorUserId: null, actorRole: null, action: 'order.settle_item_not_reserved', entityType: 'Order', entityId: order.id, after: { anomalies, needsHumanReview: anomalies.some((a) => a.outcome === 'attention') } },
        });
      }
      // v1.79 (M-59) — nace la colocación, en ESTA transacción y DESPUÉS del bucle de piezas. Una línea «requiere atención» no
      // crea fila de preparación.
      const hasAccessories = (order.accessoryLines?.length ?? 0) > 0;
      const placementId = await this.createVaultPlacement(tx, order, now, lines, hasAccessories);
      // 💰 §BOVEDA-WA-ACC (2.2): en la MISMA tx — `reserved → sold` + existencias (§AC.6 (4)) y UNA fila de custodia por renglón
      // (`skipDuplicates` ⇒ el reintento del webhook no duplica). Sin envío: `shipmentRequestId = null`.
      if (hasAccessories && placementId) {
        const acc = await settleAccessories(tx, order, null, now);
        vaultAccessoryAnomalies.push(...acc.anomalies);
        await createVaultAccessoryItems(tx, placementId, order.id, now);
      }
      return true;
    });
    // v1.79.4 — el perdedor de la carrera ⛔ no avisa: ni AV-2 ni auditoría de anomalías (su bucle no
    // corrió). Su marcador `ProcessedStripeEvent` queda: el 200 es correcto (el settle ya está hecho).
    if (!settled) return;
    await this.captureStripeFee('order', order.id, order.stripePaymentIntentId);
    if (lateDiscount) await this.auditLateDiscount(order.id);
    await this.auditAccessoryAnomalies(order, vaultAccessoryAnomalies);
    await this.reconcile?.afterSettle({ orderId: order.id, orderNumber: order.orderNumber, records, supersededOrderIds });
    // v1.74 (§R) — `AV-2`, POST-COMMIT y best-effort. Las DOS ramas del settle lo mandan (bóveda
    // aquí, `direct_ship` en `settleDirectShipOrder`): el criterio 200 no distingue por ruta de
    // fulfillment, distingue por **quién recibe**.
    await this.notifyOrderSettled(order);
    // v1.102⟨mkt-fase2⟩ (§MKT.H.6): rama BÓVEDA, post-commit y best-effort.
    await this.enqueuePurchaseMeasurement(order.id);
    // rev v1.87⟨wishlist⟩ (816): rama BÓVEDA.
    await this.consumeWishlist(order.id);
  }

  /**
   * §BOVEDA-COBRADA-SIN-PIEZAS — la tx del settle con REINTENTO acotado ante deadlock/serialización: dos liquidaciones que
   * compiten por la misma copia equivalente pueden cruzar candados de fila (el CAS decide quién gana; el perdedor reintenta).
   * Un fallo que no es de concurrencia se propaga (Stripe reintenta el evento; el marcador de idempotencia se revierte).
   */
  private async settleTx<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.prisma.$transaction(fn, { maxWait: 10_000, timeout: 30_000 });
      } catch (e) {
        const msg = e instanceof Error ? e.message : '';
        const retriable =
          (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === 'P2034' || e.code === 'P2028')) ||
          /deadlock detected|could not serialize|40P01|40001/i.test(msg);
        if (!retriable || attempt >= 5) throw e;
        await new Promise((r) => setTimeout(r, 20 + Math.floor(Math.random() * 60) * (attempt + 1)));
      }
    }
  }

  /** §D9 8.3 — esperas de los reintentos en segundo plano tras el intento en línea (0 s ya hecho; luego 2 s y 10 s). Pruebas lo acortan. */
  feeRetryDelaysMs: number[] = [2_000, 10_000];
  /** Reintentos pendientes (para que las pruebas los esperen); los temporizadores no mantienen vivo el proceso (`unref`). */
  readonly feeRetries = new Set<Promise<void>>();

  /** Un intento: lee el costo REAL y lo escribe UNA vez. `true` ⇔ Stripe devolvió el dato (se escribió o ya estaba). Nunca lanza. */
  private async tryCaptureStripeFee(kind: 'order' | 'shipment', id: string, paymentIntentId: string): Promise<boolean> {
    try {
      const fee = await this.stripe.getStripeFeeCents(paymentIntentId);
      if (fee === null) return false;
      if (kind === 'order') {
        await this.prisma.order.updateMany({ where: { id, feeConvention: 'FEE_INCLUDED', stripeFeeCents: null }, data: { stripeFeeCents: fee } });
      } else {
        await this.prisma.shipmentRequest.updateMany({ where: { id, feeConvention: 'FEE_INCLUDED', stripeFeeCents: null }, data: { stripeFeeCents: fee } });
      }
      return true;
    } catch (e) {
      this.logger.warn(`No se pudo guardar el costo de Stripe de ${kind} ${id}: ${(e as Error).message}`);
      return false;
    }
  }

  /**
   * §D9 (docs/specs/D9_COMISION.md §3 y §8.3) — guarda el costo REAL de Stripe (`stripeFeeCents`) de un cobro ya liquidado.
   * POST-COMMIT y BEST-EFFORT (un fallo jamás revierte ni falla un pago ya cobrado). IDEMPOTENTE y de una sola escritura:
   * el `WHERE` exige `feeConvention = FEE_INCLUDED` y `stripeFeeCents IS NULL` ⇒ un reintento del webhook no pisa el valor
   * ni toca filas viejas (`FEE_ON_TOP` siguen con su `processingFeeCents`). Intento en línea (0 s) y, si Stripe aún no lo
   * tiene, 2 reintentos en SEGUNDO PLANO (2 s y 10 s) sin bloquear la liquidación; lo que falte lo concilia el cron de 30 min
   * (`reconcileStripeFees`); pasados 30 días queda estimado y marcado (8.1).
   */
  private async captureStripeFee(kind: 'order' | 'shipment', id: string, paymentIntentId: string | null): Promise<void> {
    if (!paymentIntentId) return;
    if (await this.tryCaptureStripeFee(kind, id, paymentIntentId)) return;
    const delays = [...this.feeRetryDelaysMs];
    if (delays.length === 0) return;
    const run = (async () => {
      for (const ms of delays) {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, ms);
          t.unref?.();
        });
        if (await this.tryCaptureStripeFee(kind, id, paymentIntentId)) return;
      }
    })().finally(() => this.feeRetries.delete(run));
    this.feeRetries.add(run);
  }

  /**
   * §D9 8.3 — conciliación (cron cada 30 min): rellena `stripeFeeCents IS NULL` de `Order`/`ShipmentRequest` FEE_INCLUDED
   * cobrados con PaymentIntent (`totalCents > 0`) de los últimos 30 días, en lotes de 100. Idempotente y a prueba de carrera
   * (`updateMany … WHERE stripeFeeCents IS NULL`); un error de Stripe deja NULL y se reintenta en la siguiente vuelta. Un
   * `fee` real de 0 se guarda como 0. Devuelve cuántas filas rellenó y cuántas siguen sin dato.
   */
  async reconcileStripeFees(now: Date = new Date()): Promise<{ filled: number; missing: number }> {
    const since = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
    let filled = 0;
    let missing = 0;
    for (const kind of ['order', 'shipment'] as const) {
      let cursor: string | undefined;
      for (;;) {
        const base = { feeConvention: 'FEE_INCLUDED' as const, stripeFeeCents: null, stripePaymentIntentId: { not: null }, totalCents: { gt: 0 }, ...(cursor ? { id: { gt: cursor } } : {}) };
        const rows: { id: string; stripePaymentIntentId: string | null }[] =
          kind === 'order'
            ? await this.prisma.order.findMany({ where: { ...base, createdAt: { gte: since }, status: { in: ['settled', 'refunded', 'chargeback'] } }, orderBy: { id: 'asc' }, take: 100, select: { id: true, stripePaymentIntentId: true } })
            : await this.prisma.shipmentRequest.findMany({ where: { ...base, ...OUTBOUND_ONLY, requestedAt: { gte: since }, status: { in: ['picking', 'guia', 'enviado', 'entregado'] } }, orderBy: { id: 'asc' }, take: 100, select: { id: true, stripePaymentIntentId: true } });
        if (rows.length === 0) break;
        for (const r of rows) {
          if (await this.tryCaptureStripeFee(kind, r.id, r.stripePaymentIntentId as string)) filled += 1;
          else missing += 1;
        }
        cursor = rows[rows.length - 1].id;
        if (rows.length < 100) break;
      }
    }
    if (filled + missing > 0) this.logger.log(`stripe-fee-reconcile: ${filled} rellenadas, ${missing} sin dato aún.`);
    return { filled, missing };
  }

  /**
   * v1.79 / v1.79.1 (M-59, API_CONTRACT §M4-VAULT.2-bis, ARCHITECTURE §4.21q) — nace la COLOCACIÓN
   * de una orden `vault` recién liquidada y sus filas por carta. ÚNICO creador de `VaultPlacement`.
   *
   * Se llama SOLO desde la rama `vault` de `onPaymentSucceeded`, dentro de su `$transaction` ⇒ una
   * orden `vault` liquidada sin colocación, o una colocación sin liquidación, o sin sus filas por
   * carta, son imposibles (`INV-VP-1`, `INV-VP-5`).
   *
   * ⭐⭐ Idempotente y a prueba de carrera por CONSTRUCCIÓN, no por lectura previa:
   *  - `createMany … skipDuplicates` ⇒ `INSERT … ON CONFLICT DO NOTHING` sobre `orderId @unique`.
   *    ⛔ No `create` a secas: dos entregas concurrentes pasan las dos el `status === 'settled'`
   *    (leído FUERA de la tx) y la segunda reventaría con `P2002` ⇒ 500 y reintento de Stripe.
   *    ⛔ No `findFirst` + `create`: es la lectura sin candado que `REL-B` enseñó a no escribir.
   *  - El id sale de `findUniqueOrThrow` por `orderId` (sentencia nueva ⇒ bajo READ COMMITTED ve la
   *    fila de quien ganó). ⛔ No del retorno de `createMany`: con `skipDuplicates` no dice cuál.
   *  - Filas por carta: TODAS las `OrderItem` de la orden (⛔ sin filtrar por el estado de la pieza:
   *    una carta que ya no se puede colocar se muestra `blocked` en la cola), `ON CONFLICT DO
   *    NOTHING` sobre `orderItemId @unique`.
   *
   * ⛔ CERO DINERO: no lee ni escribe importes. ⛔ No toca la pieza (`InventoryStatus` no cambia).
   */
  private async createVaultPlacement(
    tx: Prisma.TransactionClient,
    order: Order & { items: OrderItem[] },
    now: Date,
    // §BOVEDA-COBRADA-SIN-PIEZAS: las líneas que SÍ tienen pieza (la copia repuesta si la hubo). Sin él, todas como estaban.
    lines: { orderItemId: string; inventoryItemId: string }[] = order.items.map((oi) => ({ orderItemId: oi.id, inventoryItemId: oi.inventoryItemId })),
    // §BOVEDA-WA-ACC: una orden con accesorios SIEMPRE tiene colocación (aunque todas sus cartas «requieran atención»).
    withAccessories = false,
  ): Promise<string | null> {
    if (lines.length === 0 && order.items.length > 0 && !withAccessories) return null; // todo «requiere atención»: no hay nada que preparar
    await tx.vaultPlacement.createMany({
      data: [{ orderId: order.id, createdAt: now }],
      skipDuplicates: true,
    });
    const { id: placementId } = await tx.vaultPlacement.findUniqueOrThrow({
      where: { orderId: order.id },
      select: { id: true },
    });
    if (lines.length > 0) {
      await tx.vaultPlacementItem.createMany({
        data: lines.map((l) => ({
          placementId,
          orderItemId: l.orderItemId,
          inventoryItemId: l.inventoryItemId,
        })),
        skipDuplicates: true,
      });
    }
    return placementId;
  }

  /** 💰 §AC.21.3 — la bitácora de las anomalías de renglón (fuera de la tx, best-effort; ⛔ nunca tumba el webhook). */
  private async auditAccessoryAnomalies(order: { id: string; orderNumber: string | null }, anomalies: readonly AccessorySettleAnomaly[]): Promise<void> {
    for (const u of anomalies) {
      const after = { lineId: u.lineId, accessoryId: u.accessoryId, quantity: u.quantity, was: u.was, ...(u.recovered ? { recovered: true } : {}) };
      this.logger.error(`ANOMALÍA al liquidar ${order.orderNumber ?? order.id}: renglón de accesorio ${u.lineId} (${u.was}) ${u.recovered ? 'recuperado de existencias libres' : 'sin existencias (settledWithoutStock)'}.`);
      await this.audit
        .log({ actorUserId: null, actorRole: null, action: u.recovered ? 'order.settle_accessory_anomaly' : 'order.settle_accessory_unbacked', entityType: 'Order', entityId: order.id, after })
        .catch((e: unknown) => this.logger.error(`No se pudo auditar la anomalía del renglón de accesorio: ${(e as Error).message}`));
    }
  }

  /**
   * v1.21-guest-checkout — liquidación de un pedido con ENVÍO DIRECTO (§4-G.6, ARCHITECTURE §4.21c).
   *
   * Diferencias con la ruta de bóveda, todas deliberadas:
   *  - Los items NO cambian de dueño: siguen `ownerType='platform'`, `ownerUserId=null`,
   *    `ownershipStatus=null`. Solo avanza `status`: `reserved → picking` (vendida y en
   *    preparación, aún físicamente en el almacén).
   *  - Se CREA el `ShipmentRequest` de fulfillment (`userId=null`, `orderId`, `status='picking'`)
   *    ya pagado: nace en `picking` y NUNCA pasa por `solicitado`.
   *  - Sus montos van en CERO a propósito: el ingreso del envío vive en `Order.shippingFeeCents`
   *    (mismo PaymentIntent). Repetirlo aquí lo contaría DOS VECES en el P&L de M7 (§4.21b).
   *  - Se capturan marca + últimos 4 de la tarjeta (único dato de pago que se persiste).
   *
   * Idempotente: el early-return por estado no liquidable (secuencial; v1.80 lista cerrada), ⭐ v1.79.4 el CAS del settle
   * (concurrente: el perdedor no escribe ni avisa), la guardia `status:'reserved'` de cada pieza y la
   * búsqueda del envío activo hacen que un reintento de Stripe no duplique nada.
   * El correo es POST-COMMIT y BEST-EFFORT: su fallo NO revierte el pago ni falla el webhook.
   */
  // C-2 (gates §AC sobre `dd26ae79`): `accessoryLines` OBLIGATORIO en el tipo ⇒ el compilador exige el `include` en cada
  // llamador (aquí y en `onChargeDisputeDirectShip`). Las lecturas siguen tolerantes (`?.length ?? 0`): sin cambio de
  // conducta, también para los dobles de las suites unitarias que construyen la orden a mano (BACKEND_NOTES §83.gates.2).
  private async settleDirectShipOrder(order: Order & { items: OrderItem[]; accessoryLines: { id: string }[] }): Promise<void> {
    // §SPEI: un pago por transferencia no tiene tarjeta (⛔ no se consulta ni se inventa).
    const card = order.stripePaymentIntentId && order.paymentMethod !== 'spei'
      ? await this.stripe.getCardDetails(order.stripePaymentIntentId).catch(() => null)
      : null;
    const now = new Date();
    // §BOVEDA-COBRADA-SIN-PIEZAS: lo que `settleLineOrReplace` hizo por línea (se reporta FUERA de la tx).
    const records: SettleRecord[] = [];
    const supersededOrderIds: string[] = [];
    const accessoryAnomalies: AccessorySettleAnomaly[] = [];
    let lateDiscount = false;

    const settled = await this.settleTx(async (tx) => {
      records.length = 0;
      supersededOrderIds.length = 0;
      accessoryAnomalies.length = 0;
      // ⭐⭐ v1.79.4 (§M4-VAULT.2-bis.1) — el MISMO CAS que la rama `vault` (ver `onPaymentSucceeded`):
      // primera escritura, estado en el `WHERE`, `count === 0` ⇒ el perdedor no escribe nada más.
      // v1.80 (§M4-VAULT.2-bis.2): mismo predicado, misma constante que el early-return.
      const won = await tx.order.updateMany({
        where: { id: order.id, status: { in: [...SETTLEABLE_ORDER_STATUSES] } },
        data: {
          status: 'settled',
          settledAt: now,
          ...(isCreditCoveredPending(order) ? { stripeFeeCents: 0 } : {}),
          ...(card ? { paymentMethodBrand: card.brand, paymentMethodLast4: card.last4 } : {}),
        },
      });
      if (won.count === 0) return false;
      // §CREDITO-TIENDA §2.1 (rama envío directo): consume el apartado, igual que la de bóveda.
      await this.consumeStoreCredit(tx, order);
      // 💰 v1.110⟨descuentos⟩ (§DSC.5 «Consumir»): rama directo, misma regla que la de bóveda.
      lateDiscount = (await consumeOrderRedemption(tx, order.id, now)).late;
      // §BOVEDA-COBRADA-SIN-PIEZAS: la MISMA función que la bóveda (⛔ no dos cuerpos). Reservada por esta orden ⇒ `picking`;
      // libre ⇒ se re-congela en `picking` (el pago confirmado manda); no disponible ⇒ copia equivalente; sin copia ⇒ «requiere
      // atención». Una pieza que otro flujo ya tiene NUNCA se le quita a nadie.
      const ctx: SettleLineContext = {
        tx,
        order: { id: order.id, userId: order.userId, orderNumber: order.orderNumber },
        mode: 'direct_ship',
        now,
        allowReplace: true,
        source: 'settle',
        failedHere: new Set<string>(),
      };
      const effective = new Map<string, string>(); // orderItemId → pieza que respalda la línea
      for (const oi of order.items) {
        const res = await settleLineOrReplace(ctx, oi);
        records.push({ orderItemId: oi.id, inventoryItemId: res.inventoryItemId, outcome: res.outcome, changed: res.changed });
        if (res.outcome.kind !== 'attention') effective.set(oi.id, res.inventoryItemId);
      }
      await releaseSupersededLeftovers(tx, ctx.failedHere);
      supersededOrderIds.push(...ctx.failedHere);
      {
        const anomalies = anomaliesOf(records);
        if (anomalies.length > 0) {
          await tx.auditLog.create({
            data: { actorUserId: null, actorRole: null, action: 'order.settle_item_not_reserved', entityType: 'Order', entityId: order.id, after: { anomalies, needsHumanReview: anomalies.some((a) => a.outcome === 'attention') } },
          });
        }
      }
      // A lo más UN envío activo por orden (invariante de aplicación, §4-G.10).
      const existing = await tx.shipmentRequest.findFirst({
        where: { orderId: order.id, status: { not: 'cancelado' } },
      });
      let shipmentId = existing?.id ?? null;
      if (!existing) {
        const createdShipment = await tx.shipmentRequest.create({
          data: {
            userId: null,
            orderId: order.id,
            addressSnapshot: (order.shippingAddressSnapshot ?? {}) as Prisma.InputJsonValue,
            status: 'picking',
            pickingAt: now,
            // CERO a propósito (ver arriba): el ingreso del envío ya está en Order.shippingFeeCents.
            shippingFeeCents: 0,
            ivaCents: 0,
            processingFeeCents: 0,
            totalCents: 0,
            // ⭐⭐ D56 / criterio **214**, `IVA-12(a)`: la convención se escribe SIEMPRE, también en
            // el envío de fulfillment con **montos en cero** (el ingreso vive en
            // `Order.shippingFeeCents`). *La convención es ABSOLUTA: no depende de que los importes
            // sean 0.* Una fila sin convención no se puede leer, valga lo que valga.
            priceConvention: PRICE_CONVENTION_OF_NEW_ROWS,
            // §D9 — la comisión de plataforma va DENTRO de `P`: fila nueva = FEE_INCLUDED (`processingFeeCents` = 0). Sin default de BD.
            feeConvention: FEE_CONVENTION_OF_NEW_ROWS,
            items: { create: order.items.filter((oi) => effective.has(oi.id)).map((oi) => ({ inventoryItemId: effective.get(oi.id) as string })) },
          },
        });
        shipmentId = createdShipment?.id ?? null;
      }
      // 💰 v1.86⟨accesorios⟩ (§AC.6 (4), criterio 712): los renglones de accesorio, DESPUÉS del bucle de piezas y en esta
      // misma tx: `reserved → sold` y existencias, o la recuperación del pago tardío; y nacen sus `ShipmentAccessoryLine`
      // en el envío que nace aquí. Las líneas sin existencias para recuperar se auditan FUERA de la tx (abajo).
      if ((order.accessoryLines?.length ?? 0) > 0) {
        const acc = await settleAccessories(tx, order, shipmentId as string, now);
        accessoryAnomalies.push(...acc.anomalies);
      }
      return true;
    });
    // v1.79.4 — el perdedor ⛔ no avisa: ni confirmación de invitado, ni AV-2, ni auditoría.
    if (!settled) return;
    await this.captureStripeFee('order', order.id, order.stripePaymentIntentId);
    if (lateDiscount) await this.auditLateDiscount(order.id);
    // 💰 §AC.6 (4) + ⭐ v1.86.6 (§AC.21.3): ruidoso, FUERA de la tx, best-effort (`.catch` como B3) — nunca tumba el webhook.
    //  - `recovered` ⇒ `order.settle_accessory_anomaly` (renglón `reserved` que el contador no respaldaba; salió de libres).
    //  - sin respaldo ⇒ `order.settle_accessory_unbacked` (+ `was`); quien prepara lo ve marcado (`settledWithoutStock`).
    for (const u of accessoryAnomalies) {
      const after = { lineId: u.lineId, accessoryId: u.accessoryId, quantity: u.quantity, was: u.was, ...(u.recovered ? { recovered: true } : {}) };
      if (u.recovered) {
        this.logger.error(`ANOMALÍA al liquidar ${order.orderNumber ?? order.id}: renglón de accesorio ${u.lineId} (${u.was}) sin apartado contado; recuperado de existencias libres.`);
      } else {
        this.logger.error(`ANOMALÍA al liquidar ${order.orderNumber ?? order.id}: renglón de accesorio ${u.lineId} (${u.was}) sin existencias para respaldarlo (settledWithoutStock).`);
      }
      await this.audit
        .log({ actorUserId: null, actorRole: null, action: u.recovered ? 'order.settle_accessory_anomaly' : 'order.settle_accessory_unbacked', entityType: 'Order', entityId: order.id, after })
        .catch((e: unknown) => this.logger.error(`No se pudo auditar la anomalía del renglón de accesorio: ${(e as Error).message}`));
    }

    // B3 — las anomalías son RUIDOSAS: la fila ÚNICA `order.settle_item_not_reserved` (con `needsHumanReview`) se escribió en la tx; el
    // aviso (log + correo al dueño) lo da `reconcile.afterSettle`.
    await this.reconcile?.afterSettle({ orderId: order.id, orderNumber: order.orderNumber, records, supersededOrderIds });

    // 💰 v1.86⟨accesorios⟩ (§AC.12, §AC.19.1): los renglones de accesorio del correo (⛔ sin foto). Best-effort: un fallo
    // al leerlos deja el correo sin ellos, ⛔ nunca tumba el webhook.
    const accessoryLines = await (async () => {
      if ((order.accessoryLines?.length ?? 0) === 0) return [];
      try {
        const rows = await this.prisma.orderAccessoryLine.findMany({
          where: { orderId: order.id },
          include: ACCESSORY_LINE_READ_INCLUDE,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        return accessoryMailLinesOf(rows);
      } catch (e) {
        this.logger.error(`guest confirmation: no se pudieron leer los renglones de accesorio de ${order.id}: ${(e as Error).message}`);
        return [];
      }
    })();
    // POST-COMMIT, BEST-EFFORT (§4.21g): un fallo del correo se loguea; la red de seguridad es el
    // `checkoutToken` ya devuelto por el checkout + el reenvío self-service + el de soporte.
    // 💰 v1.110.1 (§DSC.6, 914): la línea del código. Best-effort como los renglones: un fallo deja el correo sin ella.
    const discount = await this.mailDiscountOf(order).catch((e: unknown) => {
      this.logger.error(`guest confirmation: no se pudo leer el código de ${order.id}: ${(e as Error).message}`);
      return null;
    });
    await this.guestMail
      .sendConfirmation({
        accessoryLines,
        discount,
        id: order.id,
        orderNumber: order.orderNumber,
        guestEmail: order.guestEmail,
        locale: order.locale,
        totalCents: order.totalCents,
        // §LAK A.3: pedido `pickup_lak` ⇒ bloque «Cómo recoger» con el botón de cita (con SPEI, solo ahora: el pago ya está confirmado).
        pickup: order.fulfillment === 'pickup_lak' ? { address: LAK_PICKUP.address, whatsappUrl: pickupWhatsappUrl(order.orderNumber ?? '', order.locale) } : null,
        // v1.51-b (§5.2): se lee la clase (F) por el ÚNICO lector declarado del blob
        // (`readFrozenCardFacts`) en vez de un cast ad-hoc con una forma paralela. Mismo
        // comportamiento (los `?? ''` se conservan); lo que cambia es que ya no hay una segunda
        // definición de «qué trae el snapshot» que pueda divergir de la del contrato.
        // El correo NO lleva imagen: la clase (P) no entra aquí.
        items: order.items.map((oi) => {
          const snap = readFrozenCardFacts(oi.cardSnapshot);
          // §4.34a.2 — `snap.name` ya trae la identidad resuelta del sellado; `productType` deja
          // omitir el `#número` del ancla en un sellado.
          return {
            name: snap.name ?? '',
            setName: snap.setName ?? '',
            number: snap.number ?? '',
            productType: snap.productType ?? 'raw',
            // v1.116⟨ids⟩ (§IDS.5): la versión CONGELADA en la línea, traducida por la plantilla en el `locale` del pedido.
            version: { language: oi.language, stampType: oi.stampType, stampLabel: oi.stampLabel, finish: oi.finish, patternCode: oi.patternCode, patternLabel: oi.patternLabel },
          };
        }),
      })
      .catch((e: unknown) =>
        this.logger.error(`guest confirmation mail failed for ${order.id}: ${(e as Error).message}`),
      );
    // v1.74 (§R) — `AV-2` para el pedido de envío directo **de un cliente REGISTRADO**. Los dos
    // envíos son mutuamente excluyentes por construcción (`guestEmail` poblado ⇔ el de arriba;
    // `guestEmail` nulo ⇔ éste), así que ⛔ nadie recibe dos confirmaciones.
    await this.notifyOrderSettled(order);
    // v1.102⟨mkt-fase2⟩ (§MKT.H.6): rama ENVÍO DIRECTO, post-commit y best-effort.
    await this.enqueuePurchaseMeasurement(order.id);
    // rev v1.87⟨wishlist⟩ (816): rama ENVÍO DIRECTO.
    await this.consumeWishlist(order.id);
  }

  /**
   * 💰 v1.110⟨descuentos⟩ (§DSC.5) — el pago llegó tras liberarse el uso del código y aun así liquidó: el cobro ya se hizo
   * con descuento y manda (puede rebasar el límite por uno). POST-COMMIT y best-effort, como el resto de bitácoras del settle.
   */
  private async auditLateDiscount(orderId: string): Promise<void> {
    await this.audit
      .log({
        actorUserId: null,
        actorRole: null,
        action: 'discount.redemption.late_consumed',
        entityType: 'Order',
        entityId: orderId,
        after: { lateConsumed: true },
      })
      .catch((e: unknown) => this.logger.error(`No se pudo auditar el uso tardío de código: ${(e as Error).message}`));
  }

  /** payment_intent.payment_failed → Order failed + libera reserva (reserved→listed). */
  async onPaymentFailed(paymentIntentId: string, lastPaymentError?: unknown): Promise<void> {
    // §PEDIDOS-FALLIDOS (PF-4): de `last_payment_error` solo viajan `type`/`code`/`decline_code` (saneados); el resto se descarta.
    await this.failAndRelease(paymentIntentId, failureFromPaymentError(lastPaymentError));
  }

  /** B5: payment_intent.canceled → misma compensación que un fallo (libera la reserva). */
  async onPaymentCanceled(paymentIntentId: string): Promise<void> {
    await this.failAndRelease(paymentIntentId, { reason: 'canceled' });
  }

  /**
   * Compensación común para pago fallido/cancelado: libera la reserva de una orden
   * (reserved→listed, item vuelve a plataforma). Un envío `solicitado` solo se cancela si el PI se CANCELÓ:
   * §RETIRO-PAGO §3 — un pago rechazado deja el retiro pagable, con piezas y accesorios reservados.
   */
  private async failAndRelease(paymentIntentId: string, failure: FailureInfo): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { stripePaymentIntentId: paymentIntentId },
      include: { items: true, accessoryLines: { select: { id: true } } },
    });
    if (order) {
      if (order.status !== 'pending') return;
      await this.prisma.$transaction(async (tx) => {
        // 🔒💰 v1.80.8.3 (§M4-VAULT.2-bis.2, tabla de escritores): CAS con el estado en el `WHERE`, ⛔ nunca
        // `update` por `id` tras la lectura sin candado de arriba — un `charge.refunded` (o un settle) confirmado
        // entre medias sería PISADO con `failed`, que es liquidable ⇒ un `succeeded` tardío liquidaría una orden con
        // el dinero devuelto. `false` ⇒ otro escritor ganó: ⛔ no se libera nada.
        // v1.84 LIVE-4 (C-2 (a) del techlead): el CAS es el helper único `failPendingOrder` — ⛔ no un `updateMany`
        // copiado aquí (candado `test/orders.failed-writer-lock.spec.ts`: lista de permitidos de un elemento).
        if (!(await failPendingOrder(tx, order.id, failure))) return;
        for (const oi of order.items) {
          // v1.68 (§4-R.2 regla 2, candado R-2): SOLO libera lo PROPIO. Tras una sustitución O1→O2, el
          // `payment_intent.canceled` del PI de O1 llega después y NO debe soltar la pieza que O2
          // acaba de reservar: `reservedByOrderId = O1` no matchea. La exclusión la da el motor.
          await tx.inventoryItem.updateMany({
            where: { id: oi.inventoryItemId, ...reservationGuard(order.id) },
            data: releaseReservationData,
          });
          await notifyStockChange([oi.inventoryItemId], tx); // §PISO-COSTO F1 (§3, SC-2)
        }
        // 💰 v1.86⟨accesorios⟩ (§AC.6 (2), criterio 711): pago fallido/cancelado ⇒ vuelven los apartados de accesorio.
        if ((order.accessoryLines?.length ?? 0) > 0) await releaseAccessoryReservations(tx, order.id);
      });
      return;
    }
    // ¿Es el pago de un envío aún no liquidado? Cancélalo para liberar los items.
    const shipment = await this.prisma.shipmentRequest.findUnique({
      where: { stripePaymentIntentId: paymentIntentId },
    });
    if (shipment && shipment.status === 'solicitado' && failure.reason === 'canceled') {
      // `REL-B/REL-C`: la precondición baja al motor. `cancelado` es terminal, así que esto no puede
      // retroceder nada — pero sí puede cancelar un envío que otro acababa de mover a `picking`, y
      // un envío que ya está en la cola de picking no se cancela por un webhook rezagado.
      await this.prisma.$transaction(async (tx) => {
        await lockShipmentWithBundles(tx, shipment.id); // §2.6i: paquete → retiro, antes de escribir
        const moved = await tx.shipmentRequest.updateMany({
          where: { id: shipment.id, status: 'solicitado' },
          data: { status: 'cancelado' },
        });
        // 💰 §BOVEDA-WA-ACC (2.6, BWA-11): un retiro que no se cobró ⇒ sus accesorios vuelven a custodia (CAS por línea).
        if (moved.count === 1) await returnWithdrawnToCustody(tx, shipment.id, new Date());
      });
      this.logger.debug(`Shipment ${shipment.id} cancelado por ${failure.reason}.`);
    }
  }

  /**
   * `charge.refund.updated` / `refund.updated` (⭐ v1.80, §9) — el `Refund` trae `metadata.paymentRefundId`:
   * `succeeded` ⇒ la fila pasa a `succeeded`; `failed|canceled` ⇒ `failed` + bitácora. Sin metadata ⇒ solo log.
   */
  async onRefundUpdated(refund: Stripe.Refund): Promise<void> {
    // §SPEI regla 9: una devolución de SALDO (sin cargo; `metadata.speiReturnId` o su `stripeRefundId`) la gobierna la tabla `SpeiBalanceReturn`, no el libro de pedidos.
    if (this.spei && (await this.spei.onBalanceRefund({ id: refund.id, status: refund.status ?? null, metadata: (refund.metadata ?? {}) as Record<string, string> }))) return;
    // §SPEI regla 12: un reembolso de PEDIDO por SPEI que falla ⇒ el dinero vuelve a nuestro saldo ⇒ cuarentena visible (el libro además marca la fila `failed`).
    if (this.spei && (refund.status === 'failed' || refund.status === 'canceled')) await this.spei.onOrderRefundFailed(refund);
    if (!this.ledger) {
      this.logger.warn('refund.updated ignorado: RefundLedgerService no disponible');
      return;
    }
    await this.ledger.onRefundUpdated({
      id: refund.id,
      status: refund.status ?? null,
      metadata: (refund.metadata ?? {}) as Record<string, string>,
    });
    // 💰 v1.95⟨pnl-finanzas⟩ (§M4-SHIP.20 B1): si el reembolso NO trae `metadata.paymentRefundId`, se hizo en el panel
    // de Stripe ⇒ nace una fila `stripe_dashboard` conciliada (idempotente con la rama de `charge.refunded`).
    const pi = typeof refund.payment_intent === 'string' ? refund.payment_intent : refund.payment_intent?.id;
    if (pi) {
      await this.ledger.reconcileStripeDashboardRefund({
        refundId: refund.id,
        amountCents: refund.amount ?? 0,
        status: refund.status ?? null,
        paymentIntentId: pi,
        refundCreatedMs: (refund.created ?? Math.floor(Date.now() / 1000)) * 1000,
        metadata: (refund.metadata ?? {}) as Record<string, string>,
      });
    }
  }

  /**
   * 💰 v1.95⟨pnl-finanzas⟩ (§M4-SHIP.20 B1) — por cada `Refund` del `charge.refunded` SIN `metadata.paymentRefundId`,
   * concilia una fila `stripe_dashboard` (idempotente por `stripeRefundId`). El PI es el del cobro.
   */
  private async reconcileDashboardRefundsOf(charge: Stripe.Charge, paymentIntentId: string): Promise<void> {
    if (!this.ledger) return;
    for (const r of charge.refunds?.data ?? []) {
      await this.ledger.reconcileStripeDashboardRefund({
        refundId: r.id,
        amountCents: r.amount ?? 0,
        status: r.status ?? null,
        paymentIntentId,
        refundCreatedMs: (r.created ?? Math.floor(Date.now() / 1000)) * 1000,
        metadata: (r.metadata ?? {}) as Record<string, string>,
      });
    }
  }

  /**
   * charge.refunded → Order `refunded`. M2: distingue reembolso PARCIAL vs TOTAL (`amount_refunded` vs
   * `amount`); solo el reembolso total transiciona la orden a `refunded`.
   *
   * ⭐ v1.80.3/.4/.5 (§M4-SHIP.17.2, §M4-SHIP.18.2/.3) — el TOTAL corre `onFullRefund` EN LA MISMA tx del
   * webhook: directo ⇒ cierra el envío vivo; bóveda ⇒ deshace la venta (reclamo por pieza, idempotente);
   * PI de un RETIRO ⇒ cierra el retiro. Independiente del ORDEN DE LLEGADA (SEC-SHIP-M5): con la orden ya
   * `refunded` por M3 la pasada re-clasifica y solo reclama lo que M3 no pudo. `Order → refunded` con
   * `status IN CHARGE_REFUNDED_SOURCE_STATUSES` (`pending, failed, settled`; v1.80.8.3, supera el
   * `IN (settled, refunded)` de M5): `refunded` ⇒ `count 0` no-op, `chargeback` se conserva. `AV-3` lo
   * manda quien hizo la TRANSICIÓN, y solo si la regla de §9 lo
   * permite (fila `order_full` no fallida, o ninguna fila del libro).
   */
  async onChargeRefunded(charge: Stripe.Charge): Promise<void> {
    const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
    if (!pi) return;
    const amount = charge.amount ?? 0;
    const amountRefunded = charge.amount_refunded ?? 0;
    const fullyRefunded = amount > 0 && amountRefunded >= amount;
    const order = await this.prisma.order.findUnique({ where: { stripePaymentIntentId: pi } });
    if (!order) {
      // ¿El cobro de un RETIRO? Total ⇒ el retiro vivo se cierra (§M4-SHIP.17.2, rama retiro).
      const shipment = await this.prisma.shipmentRequest.findUnique({ where: { stripePaymentIntentId: pi }, select: { id: true } });
      if (!shipment || !fullyRefunded || !this.fullRefund) return;
      const pass = await this.prisma.$transaction(async (tx) => {
        return this.fullRefund!.onFullRefund(tx, { shipmentRequestId: shipment.id }, 'charge_refunded', null);
      });
      await afterAutoCloseVia(this.moduleRef, pass?.closedShipmentIds ?? []);
      return;
    }
    // 💰 v1.95⟨pnl-finanzas⟩ (§M4-SHIP.20 B1, candado REF-DASH-1): un reembolso hecho DIRECTO en el panel de Stripe
    // (sin `metadata.paymentRefundId`) nace como fila `stripe_dashboard` conciliada — idempotente, corre tanto en el
    // PARCIAL como en el TOTAL (⛔ ya no «solo loguea»). No afecta la transición de estado de abajo.
    await this.reconcileDashboardRefundsOf(charge, pi);
    if (!fullyRefunded) {
      // M2: reembolso parcial → no cambia el estado terminal de la orden (queda registrado en Stripe; la
      // conciliación por fila es `charge.refund.updated`).
      this.logger.log(
        `Order ${order.id}: reembolso PARCIAL (${amountRefunded}/${amount}); sin cambio de estado.`,
      );
      return;
    }
    if (!this.fullRefund) {
      // Modo legado (tests unitarios sin el servicio): el estado, con el CAS en el `WHERE`, y `AV-3` una vez.
      if (order.status === 'refunded') return;
      // 🔒💰 v1.80.8.3: la MISMA lista que la rama con `fullRefund` (⛔ nunca dos listas).
      const legacy = await this.prisma.order.updateMany({
        where: { id: order.id, status: { in: [...CHARGE_REFUNDED_SOURCE_STATUSES] } },
        data: { status: 'refunded', refundedAt: new Date() },
      });
      if (legacy.count === 1) await this.notifyOrderRefunded(order, order.fulfillmentMode === 'vault' && order.status === 'settled');
      return;
    }
    // SC-6: puede interbloquearse con la liquidación de un pedido pagado en parte con crédito ⇒ reintento acotado (solo BD).
    const outcome = await this.settleTx(
      async (tx) => {
        // El cierre toma sus candados (envíos → piezas → Order) y sella; `Order → refunded` va después, bajo
        // el mismo candado de fila que la pasada ya tomó. Independiente del orden de llegada (SEC-SHIP-M5).
        const pass = await this.fullRefund!.onFullRefund(tx, { orderId: order.id }, 'charge_refunded', null);
        // 🔒💰 v1.80.8.3 (§M4-SHIP.18.2): desde `pending`, `failed` y `settled` (⛔ ya no solo `settled`: una orden
        // `pending`/`failed` que se queda así es LIQUIDABLE y el `succeeded` tardío la liquidaría con el dinero
        // devuelto). `refunded` ⇒ `count 0` (no-op); `chargeback` ⇒ se conserva (v1.80.7.2).
        const moved = await tx.order.updateMany({
          where: { id: order.id, status: { in: [...CHARGE_REFUNDED_SOURCE_STATUSES] } },
          data: { status: 'refunded', refundedAt: new Date() },
        });
        if (order.creditAppliedCents > 0) await this.returnCreditOnFullRefund(tx, order.id);
        return { transitioned: moved.count === 1, statusUnderLock: pass.orderStatusUnderLock, closed: pass.closedShipmentIds ?? [] };
      },
    );
    // 💰 §19.8: la guía de los envíos cerrados se cancela en Skydropx DESPUÉS del commit (best-effort).
    await afterAutoCloseVia(this.moduleRef, outcome.closed);
    // ⭐ `AV-3` (§R.3) — POST-COMMIT y best-effort; una vez: quien hizo la TRANSICIÓN a `refunded`
    // (M3 en su tx de confirmación o este webhook, el que llegue primero; el otro no manda nada).
    // v1.80.8.3: variante `vault` ⇔ `vault` ∧ estado bajo candado `settled` (una nunca liquidada no tuvo bóveda).
    if (outcome.transitioned) {
      await this.notifyOrderRefunded(order, order.fulfillmentMode === 'vault' && outcome.statusUnderLock === 'settled');
    }
  }

  /**
   * ⭐ `AV-3` (§R.3) — TE DEVOLVIMOS TU DINERO, solo con reembolso TOTAL. Destinatario: `guestEmail ??
   * user.email` (§R.5: *el reembolso le toca a los dos*). ⛔ Nunca a una cuenta anonimizada (§R.5.a).
   * ⭐ v1.80 (§9): sale SOLO si la orden tiene fila `order_full` no fallida o ninguna fila del libro (con
   * filas de carta faltante el cliente ya recibió `AV-12`). Variante `vault` (§M4-SHIP.18.6).
   */
  private async notifyOrderRefunded(order: Order, vaultVariant: boolean): Promise<void> {
    if (this.ledger && !(await this.ledger.av3Allowed(order.id))) return;
    await this.safeNotify(order.id, async () => {
      const recipient = order.guestEmail
        ? { email: order.guestEmail, locale: order.locale }
        : await this.prisma.user
            .findUnique({
              where: { id: order.userId ?? '' },
              select: { email: true, locale: true, anonymizedAt: true },
            })
            .then((u) =>
              // v1.80.9 (§M6-U.8 (a) E-4): sin correo ⇒ sin destinatario ⇒ el `logger.warn` de abajo.
              u && !u.anonymizedAt && u.email ? { email: u.email, locale: order.locale ?? u.locale } : null,
            );
      if (!recipient) {
        this.logger.warn(`order notice mail skipped for ${order.id}: no recipient email`);
        return null;
      }
      // §CREDITO-TIENDA: lo devuelto = tarjeta + crédito consumido (un apartado liberado no se «devuelve» aquí).
      const hold = order.creditAppliedCents > 0 ? await this.prisma.storeCreditHold.findUnique({ where: { orderId: order.id }, select: { status: true } }) : null;
      const creditCents = hold?.status === 'consumed' ? order.creditAppliedCents : 0;
      const cardCents = order.creditAppliedCents > 0 ? cardChargeCents(order) : order.totalCents;
      return {
        ...orderRefundedTemplate(
          {
            orderNumber: order.orderNumber ?? '',
            // Invitado ⇒ `null` ⇒ sin CTA: el detalle del pedido exige sesión.
            orderId: order.guestEmail ? null : order.id,
            totalCents: cardCents + creditCents,
            ...(creditCents > 0 ? { storeCredit: { cardCents, creditCents } } : {}),
            // ⭐ v1.80.4 (§M4-SHIP.18.6): variante `vault` de `AV-3`.
            vault: vaultVariant,
            viaSpei: order.paymentMethod === 'spei',
          },
          recipient.locale,
        ),
        to: recipient.email,
      };
    });
  }

  /**
   * charge.dispute.created (contracargo) → Order `chargeback`.
   *
   * v1.21.2 (T1) — **ramifica por `Order.fulfillmentMode`**, el único discriminador canónico de
   * ruta de fulfillment (D4, ARCHITECTURE §4.21d). El `switch` es EXHAUSTIVO y RUIDOSO: un modo
   * nuevo **lanza** en vez de comportarse como otro en silencio.
   *  - `vault`: comportamiento v1.21 sin cambio (abajo).
   *  - `direct_ship`: tabla normativa de §4-G.6 — **el envío manda** (§4.21c-bis).
   */
  async onChargeDispute(dispute: Stripe.Dispute): Promise<void> {
    const pi = typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id;
    if (!pi) return;
    const order = await this.prisma.order.findUnique({
      where: { stripePaymentIntentId: pi },
      include: { items: true, accessoryLines: { select: { id: true } } },
    });
    if (!order) return;
    // §CREDITO-TIENDA §2.1: en un contracargo el apartado vivo pasa a consumido; ⛔ nada se devuelve solo.
    if (order.creditAppliedCents > 0) {
      await this.prisma.$transaction((tx) => this.requireCredit().consume(tx, { orderId: order.id }));
    }
    switch (order.fulfillmentMode) {
      case 'direct_ship':
        return this.onChargeDisputeDirectShip(order);
      case 'vault':
        return this.onChargeDisputeVault(order);
      default: {
        const mode: string = order.fulfillmentMode;
        this.logger.error(
          `Contracargo sobre un fulfillmentMode no soportado (${mode}) en la orden ${order.id}: ` +
            'no se aplica ningún reverso automático. Requiere decidir su regla de inventario.',
        );
        throw new Error(`Unsupported fulfillmentMode in chargeback: ${mode}`);
      }
    }
  }

  /**
   * v1.21.2 (T1, §4-G.6 / ARCHITECTURE §4.21c-bis) — contracargo de un pedido con **ENVÍO
   * DIRECTO**. La decisión la toma el **estado del envío**, no el del item:
   *
   * Tabla normativa (§4-G.6, copiada LITERAL — este docblock no la reinterpreta):
   *
   * | Envío | ShipmentRequest | InventoryItem | needsManual |
   * |---|---|---|---|
   * | no existe / `cancelado` | — | **`reserved → listed`** + `chargeback_return` | `false` |
   * | `solicitado\|picking\|guia` | **→ `cancelado`** (misma tx) | **CONGELADO** en `picking` | `true` |
   * | `enviado\|entregado` | sin cambio | sin cambio | `true` |
   *
   * **Por qué NO se re-lista con envío vivo:** re-listar es una acción automática que vuelve a
   * VENDER, y el envío seguía en `pickingList()` ⇒ la misma pieza única podía venderse a un
   * segundo comprador mientras el operador la metía en la caja del contracargo (double-sell
   * físico). Además un contracargo no prueba nada todavía: podemos ganar la disputa. Por eso la
   * pieza se **congela** (doblemente fuera de venta: `picking ∉ {listed,in_stock}` y su envío sale
   * de la cola) y el desenlace lo confirma un humano con
   * `POST /admin/orders/:id/chargeback-inventory` (§M3).
   *
   * **T1-b (techlead) — la fila 1 autoriza SOLO `reserved → listed`, y solo eso hace el código.**
   * Una pieza en `reserved` nunca se pagó ni se movió del estante: re-listarla es trivialmente
   * correcto. Una en **`picking`** pertenece a un pedido LIQUIDADO que el operador ya sacó del
   * estante; que su envío esté `cancelado` **no** significa que la carta volviera sola a su slot.
   * Ampliarlo a `picking` reabría el double-sell por un camino 100% automático: una **segunda**
   * `charge.dispute.created` (otro `event.id`, así que no la deduplica el guard de idempotencia)
   * encuentra el envío ya `cancelado`, cae en esta rama y re-listaría la pieza congelada.
   * Una pieza en `picking` con envío cancelado **se queda congelada** y va al desenlace humano.
   *
   * **`chargebackNeedsManual` es MONÓTONO aquí: solo sube a `true`, nunca baja.** Bajarlo es
   * competencia EXCLUSIVA de `resolveChargebackInventory` (la confirmación humana). Si un segundo
   * evento de disputa lo bajara, el caso desaparecería de la cola de M3 sin que nadie hubiera
   * confirmado dónde está la carta — se perdería la única señal de que faltaba una decisión.
   */
  private async onChargeDisputeDirectShip(order: Order & { items: OrderItem[]; accessoryLines: { id: string }[] }): Promise<void> {
    const closed: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      // Envío de FULFILLMENT de esta orden (el más reciente). Un retiro de bóveda no lleva
      // `orderId`, así que esta consulta nunca lo confunde con el envío de la orden.
      const shipment = await tx.shipmentRequest.findFirst({
        where: { orderId: order.id },
        orderBy: { requestedAt: 'desc' },
      });
      const status = shipment?.status;
      const isLive = status === 'solicitado' || status === 'picking' || status === 'guia';
      const isShippedOut = status === 'enviado' || status === 'entregado';
      let needsManual = false;

      if (isLive) {
        // Sale de la cola de picking en la MISMA transacción (pickingList() filtra status:'picking').
        // `REL-B/REL-C`: la precondición (`isLive`, leído sin candado) baja al `WHERE`. Una `$tx` no
        // basta —`READ COMMITTED` no bloquea el `findFirst` de arriba— y `needsManual` ya es
        // monótono, así que el peor caso de `count === 0` es «otro lo cerró primero», no una
        // regresión de estado.
        const moved = await tx.shipmentRequest.updateMany({
          where: { id: shipment!.id, status: { in: ['solicitado', 'picking', 'guia'] } },
          data: { status: 'cancelado' },
        });
        // 💰 §M4-SHIP.19.8 «Cancelación automática» (criterio 244, `C-SDX-5`): sello en ESTA tx, `cancel` post-commit.
        if (moved.count === 1 && (await cancelProviderLabelIfAny(tx, shipment!.id, 'auto_close')) === 'sealed') closed.push(shipment!.id);
        // La pieza NO se toca: queda CONGELADA en `picking` (fuera de venta) hasta que un humano
        // confirme dónde está físicamente.
        needsManual = true;
      } else if (isShippedOut) {
        // Ya salió: no la tenemos, no se re-agrega. Gestión manual (pelear la disputa con la guía).
        needsManual = true;
      } else {
        // Sin envío (orden `pending`) o envío ya `cancelado`.
        // T1-b: la guardia es `status: 'reserved'` EXACTO — la letra de la fila 1 de la tabla.
        // Una pieza en `picking` NO se re-lista aquí: se queda congelada para el desenlace humano
        // (su envío cancelado no prueba que la carta haya vuelto al estante).
        for (const oi of order.items) {
          const item = await tx.inventoryItem.findUnique({ where: { id: oi.inventoryItemId } });
          if (!item) continue;
          // v1.68 (§4-R.2 regla 2): reservada por ESTA orden (o legada); limpia dueño/vencimiento.
          const reverted = await tx.inventoryItem.updateMany({
            where: { id: oi.inventoryItemId, ...reservationGuard(order.id) },
            data: releaseReservationData,
          });
          if (reverted.count === 1) await notifyStockChange([oi.inventoryItemId], tx); // §PISO-COSTO F1 (§3, SC-2): contracargo sin liquidar
          if (reverted.count !== 1) {
            // Pieza fuera de `reserved` (típicamente `picking` congelada por una disputa previa):
            // no se toca y el caso sigue necesitando confirmación humana.
            if (item.status === 'picking' || item.status === 'shipped') needsManual = true;
            continue;
          }
          await tx.inventoryMovement.create({
            data: {
              itemId: oi.inventoryItemId,
              fromStatus: item.status,
              toStatus: 'listed',
              reason: MovementReason.chargeback_return,
              note: `chargeback order ${order.orderNumber ?? order.id}`,
            },
          });
        }
        // 💰 v1.86⟨accesorios⟩ (§AC.6 (2)/(7)): un pedido sin envío (nunca liquidado) suelta su APARTADO de accesorios,
        // igual que las piezas `reserved`. ⛔ Lo vendido no se mueve: el contracargo no mueve existencias por sí solo.
        if ((order.accessoryLines?.length ?? 0) > 0) await releaseAccessoryReservations(tx, order.id);
      }

      await tx.order.update({
        where: { id: order.id },
        data: {
          status: 'chargeback',
          // MONÓTONO (T1-b): `undefined` = no se toca. El webhook solo puede SUBIR el flag; bajarlo
          // es competencia exclusiva del desenlace humano (`resolveChargebackInventory`).
          chargebackNeedsManual: needsManual ? true : undefined,
        },
      });
    });
    await afterAutoCloseVia(this.moduleRef, closed);
  }

  /**
   * Contracargo de un pedido a BÓVEDA (comportamiento v1.21, sin cambio). Consciente del estado
   * FÍSICO de la carta:
   *  - Sigue en bóveda (no enviada/entregada) → revierte a plataforma (`listed`) +
   *    InventoryMovement `chargeback_return` (la tenemos, la recuperamos).
   *  - Ya enviada/entregada (retiro del cliente) → NO se re-agrega: gestión manual.
   *
   * Aquí SÍ es correcto preguntar por `ShipmentItem` en `enviado|entregado`: el retiro de bóveda
   * nace del cliente y **no** lleva `orderId`, así que no hay "envío de la orden" que consultar.
   * (En `direct_ship` ese criterio era el bug: un envío en `picking`/`guia` no coincidía.)
   */
  private async onChargeDisputeVault(order: Order & { items: OrderItem[]; accessoryLines?: { id: string }[] }): Promise<void> {
    const emptiedClosed: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      let needsManual = false;
      // ⭐ v1.80.1 / 🔒 v1.80.3 (SEC-SHIP-M3, §M4-SHIP.15.9): la pieza VIGENTE de cada línea sigue la cadena de casos
      // `replaced` de ESA `OrderItem` (`currentPieceOf`, tope de profundidad y detección de ciclo ⇒ `needsManual`,
      // cero escrituras); y solo se revierte si su origen (`resolveOrigin`) sigue siendo esta línea: si el cliente
      // la RE-COMPRÓ, ya es de otra compra y no se toca. ⛔ Nunca «la carta repuesta y el dinero».
      const current = await currentPiecesOf(tx, order.items);
      const targetIds = [...current.values()].flatMap((c) => (c.kind === 'piece' ? [c.inventoryItemId] : []));
      // 💰 §2.6i: orden único de candados — paquete → retiro → piezas → pedido, antes que cualquier escritura del contracargo. Incluye los
      // retiros SIN PAGAR de sus cartas (§RETIRO-PAGO §7), que esta tx puede tener que cerrar.
      const unpaid = this.fullRefund ? await this.fullRefund.unpaidWithdrawalIds(tx, targetIds) : [];
      if ((order.accessoryLines?.length ?? 0) > 0 || unpaid.length > 0) await lockVaultOrderContext(tx, order.id, unpaid);
      const taken: string[] = [];
      const origins = order.userId && targetIds.length > 0 ? await resolveOriginsBatch(tx, order.userId, targetIds) : new Map();
      for (const oi of order.items) {
        const cur = current.get(oi.id);
        if (!cur || cur.kind === 'ambiguous') {
          this.logger.error(`Contracargo ${order.id}: cadena de reposiciones ambigua en la línea ${oi.id} (${cur?.kind === 'ambiguous' ? cur.reason : 'sin cadena'}); gestión manual.`);
          needsManual = true;
          continue;
        }
        const origin = origins.get(cur.inventoryItemId) ?? null;
        if (origin && origin.orderItemId !== oi.id) {
          needsManual = true;
          continue;
        }
        const item = await tx.inventoryItem.findUnique({ where: { id: cur.inventoryItemId } });
        if (!item) continue;
        // ¿La carta ya salió físicamente (enviada/entregada)? §RETIRO-SALIDA: en el RETIRO DE BÓVEDA la pieza pasa a `withdrawn` al
        // ENVIARSE (antes, al entregarse); la señal canónica sigue siendo un ShipmentItem cuyo ShipmentRequest esté en
        // `enviado`/`entregado`.
        // (v1.21.2: esto vale SOLO aquí. En `direct_ship` el item sí avanza con el envío
        // —picking/shipped/delivered— y la decisión la toma el estado del envío, ver arriba.)
        const shippedOut = await tx.shipmentItem.findFirst({
          where: {
            inventoryItemId: item.id,
            shipmentRequest: { status: { in: ['enviado', 'entregado'] } },
          },
        });
        if (shippedOut) {
          // Ya no la tenemos: no se re-agrega al inventario; gestión manual.
          needsManual = true;
          continue;
        }
        // Sigue en bóveda: revertir a inventario de plataforma.
        // v1.68 (§4-R.2 regla 2): si la pieza está `reserved`, solo si es de ESTA orden (o legada); una
        // pieza reservada por OTRA orden no se toca (queda para gestión manual). Fuera de `reserved`
        // (lo normal: `in_custody` tras el settle) se revierte como hoy y se limpia dueño/vencimiento.
        // ⭐ v1.80.1 (H9 / D-SHIP-2, PS-8): una pieza `lost|damaged` A NOMBRE DEL CLIENTE (caso «Por reponer»
        // abierto) NO vuelve a la venta como buena: `status ∈ {in_custody, reserved}` en el WHERE ⇒ `count 0`
        // ⇒ `needsManual` (el súper-admin anula el caso, §M4-SHIP.15.10).
        const reverted = await tx.inventoryItem.updateMany({
          where: {
            id: item.id,
            status: { in: ['in_custody', 'reserved'] },
            OR: [
              { status: { not: 'reserved' } },
              { reservedByOrderId: order.id },
              { reservedByOrderId: null },
            ],
          },
          data: {
            ownerType: 'platform',
            ownerUserId: null,
            ownershipStatus: null,
            status: 'listed',
            ...clearReservation,
          },
        });
        if (reverted.count !== 1) {
          needsManual = true;
          continue;
        }
        taken.push(item.id);
        await notifyStockChange([item.id], tx); // §PISO-COSTO F1 (§3, SC-2): reembolso/contracargo que devuelve la pieza
        await tx.inventoryMovement.create({
          data: {
            itemId: item.id,
            fromStatus: item.status,
            toStatus: 'listed',
            reason: MovementReason.chargeback_return,
            note: `chargeback order ${order.id}${item.id !== oi.inventoryItemId ? ` · pieza repuesta de ${oi.inventoryItemId}` : ''}`,
          },
        });
      }
      await tx.order.update({
        where: { id: order.id },
        data: { status: 'chargeback', chargebackNeedsManual: needsManual },
      });
      // v1.79 (M-59, §M4-VAULT.6) — tras un contracargo ninguna pieza de esta orden sigue siendo
      // «del cliente en custodia» ⇒ no hay nada que colocar. Misma tx, al final, sin actor (lo
      // canceló el sistema). El estado va en el `WHERE`: una colocación ya `placed`/`cancelled` no se
      // toca, y `count === 0` NO es error.
      // 💰 §BOVEDA-WA-ACC (2.8): con accesorios en la colocación se lee ANTES del CAS (¿estaba `pending` o ya `placed`?).
      const accPlacement =
        (order.accessoryLines?.length ?? 0) > 0
          ? await tx.vaultPlacement.findUnique({ where: { orderId: order.id }, select: { id: true, status: true, _count: { select: { accessoryItems: true } } } })
          : null;
      const cancelledNow = await tx.vaultPlacement.updateMany({
        where: { orderId: order.id, status: 'pending' },
        data: {
          status: 'cancelled',
          cancelledAt: new Date(),
          cancelledByUserId: null,
          cancelReason: 'chargeback',
        },
      });
      if (accPlacement && accPlacement._count.accessoryItems > 0) {
        // Custodia a 0 y `restock` de lo que SEGUÍA en custodia (lo ya enviado no vuelve); idempotente por el CAS de cada fila.
        const restocked = await restockVaultCustody(tx, order.id, new Date(), { placementCancelledNow: cancelledNow.count === 1 });
        // 💰 §2.6e (BWA-39): igual que el reembolso total, los retiros que quedaron sin unidades se cancelan (y el envío pagado se devuelve).
        if (this.fullRefund) emptiedClosed.push(...(await this.fullRefund.closeEmptiedByChargeback(tx, restocked.emptiedShipmentIds)));
        // Una colocación ya `placed` con accesorios también se cancela (`chargeback`, sistema); las cartas siguen su regla de siempre.
        if (accPlacement.status === 'placed') {
          await tx.vaultPlacement.updateMany({
            where: { id: accPlacement.id, status: 'placed' },
            // §2.6c (menor 5): se CONSERVAN placedAt/placedByUserId/locationId (historia de dónde se guardaron las cartas).
            data: { status: 'cancelled', cancelledAt: new Date(), cancelledByUserId: null, cancelReason: 'chargeback' },
          });
        }
      }
      // 💰 §RETIRO-PAGO §7: después del restock; el retiro sin pagar con una carta devuelta a la plataforma se cancela entero.
      if (this.fullRefund) emptiedClosed.push(...(await this.fullRefund.closeUnpaidWithdrawals(tx, taken, 'charge_refunded', null, 'emptied_by_chargeback')));
    });
    // §2.6e (BWA-39): post-commit — cancela el PaymentIntent del retiro `solicitado` vaciado y devuelve el envío ya pagado.
    await afterAutoCloseVia(this.moduleRef, emptiedClosed);
  }

  /**
   * Fix 5 (M1): cierre de disputa. `charge.dispute.closed` trae `dispute.status`
   * (`won`/`lost`); `charge.dispute.funds_reinstated` fuerza `won`.
   *  - Ganamos → estado terminal correcto: los fondos vuelven (Order `settled`). Si el item
   *    se revirtió y seguía en bóveda, se QUEDA en inventario (no se toca aquí).
   *  - Perdimos → `chargeback` terminal.
   *
   * **v1.21.2 (T1) — `direct_ship`: el flag `chargebackNeedsManual` NO se limpia aquí.** Ganar la
   * disputa **NO re-expide automáticamente**: el envío original ya fue `cancelado` y la pieza sigue
   * CONGELADA, así que el caso debe seguir visible en la cola de M3 hasta que un humano confirme
   * dónde está la carta y ejecute `POST /admin/orders/:id/chargeback-inventory` (`reexpedir` si
   * ganamos, `recuperada`/`no_recuperada` si no). Automatizarlo presupondría una realidad física
   * que nadie comprobó. **Lo mismo aplica al desenlace `lost`** por la misma razón: limpiar el flag
   * dejaría la pieza congelada para siempre y fuera de toda cola. En la ruta de **bóveda** no hay
   * pieza congelada, así que se conserva el comportamiento v1.21 (el flag se limpia).
   */
  async onChargeDisputeClosed(dispute: Stripe.Dispute, forced?: 'won' | 'lost'): Promise<void> {
    const pi = typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id;
    if (!pi) return;
    const order = await this.prisma.order.findUnique({ where: { stripePaymentIntentId: pi } });
    if (!order) return;

    // `undefined` = no se toca el flag (lo resolverá el humano en `chargeback-inventory`).
    const clearManualFlag = order.fulfillmentMode === 'direct_ship' ? undefined : false;

    const outcome = forced ?? (dispute.status === 'won' ? 'won' : dispute.status === 'lost' ? 'lost' : null);
    if (outcome === 'won') {
      await this.prisma.order.update({
        where: { id: order.id },
        data: {
          status: 'settled',
          settledAt: order.settledAt ?? new Date(),
          disputeOutcome: 'won',
          chargebackNeedsManual: clearManualFlag,
        },
      });
    } else if (outcome === 'lost') {
      await this.prisma.order.update({
        where: { id: order.id },
        data: {
          status: 'chargeback',
          disputeOutcome: 'lost',
          chargebackNeedsManual: clearManualFlag,
        },
      });
    } else {
      this.logger.debug(`dispute.closed status=${dispute.status}: sin cambio terminal.`);
    }
  }
}
