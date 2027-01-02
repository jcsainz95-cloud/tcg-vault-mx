import { releaseOrderRedemption } from '../discounts/redemption';
import { releaseOrderStoreCredit } from '../store-credit/store-credit.service';
import { Prisma } from '@prisma/client';
import { FailureInfo, sanitizeFailureDetail } from './order-failure';

/**
 * reservation.ts — LA RESERVA TIENE DUEÑO (v1.68, API_CONTRACT §4-R, ARCHITECTURE §4.48.2, M-53).
 *
 * Una pieza `reserved` sabe QUÉ orden la reservó (`reservedByOrderId`) y HASTA CUÁNDO
 * (`reservedUntil`). De aquí salen las tres piezas que TODA ruta de reserva/liberación comparte, para
 * que no haya dos cuerpos que puedan divergir:
 *
 *  - {@link ORDER_RESERVATION_TTL_MIN} — el único TTL (bóveda e invitado).
 *  - {@link reservationGuard} — el `where` de TODA salida de `reserved` (regla 2 de §4-R.2): solo el
 *    dueño libera/liquida. Sin esto, el webhook `payment_intent.canceled` del PI viejo liberaría la
 *    pieza que la orden nueva acaba de reservar tras una sustitución.
 *  - {@link lockReservationGate} — la PUERTA POR CLIENTE (`pg_advisory_xact_lock`), misma ceremonia
 *    que `lockFxGate` (§5.5): candado → releer POR EL MISMO `tx` → decidir → escribir. Sin ella, dos
 *    llamadas simultáneas del mismo cliente pasan el pre-scan sin ver la orden de la otra.
 */

/**
 * Minutos que una orden `pending` retiene la reserva antes del barrido (`order-reservation-sweep`).
 * Es `GUEST_ORDER_RESERVATION_TTL_MIN` RENOMBRADA (§4-R.1): aplica a las DOS rutas. Decisión del
 * arquitecto vetable por el dueño (§4.48.10): si quiere otro plazo, se cambia AQUÍ y solo aquí.
 */
export const ORDER_RESERVATION_TTL_MIN = 60;

/** Vencimiento de una reserva creada o RENOVADA en `now` (§4-R.2 regla 4: el reuso renueva). */
export function reservedUntilFrom(now: Date): Date {
  return new Date(now.getTime() + ORDER_RESERVATION_TTL_MIN * 60 * 1000);
}

/**
 * ⭐⭐ El `where` de TODA transición que SALE de `reserved` (compensación, webhook, contracargo,
 * barrido y liquidación): la pieza tiene que estar `reserved` Y ser de la orden que dispara la
 * transición. **Transitorio M-53:** admite además `reservedByOrderId IS NULL` (reserva LEGADA,
 * anterior a la migración). Esa rama se retira cuando
 * `SELECT count(*) FROM "InventoryItem" WHERE status='reserved' AND "reservedByOrderId" IS NULL`
 * sea `0` en producción (deuda con comprobación, ARCHITECTURE §4.48.7(5)).
 */
export function reservationGuard(orderId: string): Prisma.InventoryItemWhereInput {
  return {
    status: 'reserved',
    OR: [{ reservedByOrderId: orderId }, { reservedByOrderId: null }],
  };
}

/** `data` que LIMPIA el dueño y el vencimiento en toda salida de `reserved` (regla 2 de §4-R.2). */
export const clearReservation = {
  reservedByOrderId: null,
  reservedUntil: null,
} as const satisfies Prisma.InventoryItemUncheckedUpdateManyInput;

/**
 * `data` completo de una LIBERACIÓN (reserved → listed, pieza de vuelta a la plataforma). Es el
 * cuerpo único que usan compensación, webhook `failed|canceled`, barrido y sustitución. Escribe la
 * titularidad de plataforma SIEMPRE: en el envío directo es un no-op (la pieza nunca dejó de ser de
 * la plataforma) y evita tener dos cuerpos que puedan divergir (T2).
 */
export const releaseReservationData = {
  status: 'listed',
  ownerType: 'platform',
  ownerUserId: null,
  ownershipStatus: null,
  ...clearReservation,
} as const satisfies Prisma.InventoryItemUncheckedUpdateManyInput;

/**
 * 💰 v1.84 LIVE-4 · TD-4 (API_CONTRACT §14.4) — la ÚNICA forma de escribir `pending → failed` al soltar una
 * reserva. CAS: el estado esperado va en el `WHERE` y es la PRIMERA escritura de la tx que libera. Devuelve si
 * la ganó. Con `false`, otro escritor (liquidación, reembolso, contracargo) ya movió la orden ⇒ el llamador
 * ⛔ NO libera piezas ni apartados y termina sin escrituras. Bajo READ COMMITTED, si otra tx tiene la fila
 * tomada, este `UPDATE` espera y Postgres re-evalúa el `WHERE` sobre la versión confirmada (TD4-3).
 * `updateMany` y no `update`: sin fila, `update` lanza `P2025`. Mismo patrón que `failAndRelease` (payments).
 */
export async function failPendingOrder(
  tx: Pick<Prisma.TransactionClient, 'order'> & Partial<Pick<Prisma.TransactionClient, 'discountRedemption'>>,
  orderId: string,
  failure: FailureInfo,
): Promise<boolean> {
  // 💰 §PEDIDOS-FALLIDOS (PF-2): el motivo viaja en la MISMA sentencia del CAS. El primero gana: quien pierde el CAS no
  // cambia nada (⛔ no se pisa el motivo de un pedido que ya no está `pending`). `detail` se sanea aquí también (PF-4).
  const { count } = await tx.order.updateMany({
    where: { id: orderId, status: 'pending' },
    data: {
      status: 'failed',
      failureReason: failure.reason,
      failureDetail: sanitizeFailureDetail(failure.detail),
      failedAt: new Date(),
    },
  });
  // 💰 v1.110⟨descuentos⟩ (§DSC.5 «Liberar»): el uso apartado del código vuelve en la MISMA tx que pone la orden en
  // `failed`. Aquí y no en cada llamador: este es el ÚNICO escritor de `pending → failed` (barrido, webhook
  // `payment_failed|canceled`, sustitución y compensación del PI), así que ningún camino puede olvidarlo.
  if (count === 1) {
    await releaseOrderRedemption(tx, orderId);
    // 💰 §CREDITO-TIENDA §2.1: el crédito apartado vuelve en la MISMA tx. ⛔ Único sitio de `pending → failed`.
    await releaseOrderStoreCredit(tx, orderId);
  }
  return count === 1;
}

/**
 * Espacio de claves del advisory lock de la puerta de reserva. Dos enteros (`pg_advisory_xact_lock(int, int)`):
 * este namespace + `hashtext(<identidad del cliente>)`. Distinto de `FX_GATE_LOCK_KEY` (una sola
 * clave bigint): no colisionan.
 */
export const RESERVATION_GATE_NAMESPACE = 63_120_959;

/** Lo mínimo que necesita {@link lockReservationGate}: el handle de una transacción de Prisma. */
export interface ReservationGateLocker {
  $executeRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
}

/**
 * Identidad del CLIENTE que reintenta (§4-R.1): `userId` (con cuenta) o, para el invitado, el correo
 * normalizado (la titularidad la prueba después el `retryOfCheckoutToken`; el correo solo SERIALIZA).
 */
export type ReservationGateIdentity = { userId: string } | { guestEmail: string };

export function reservationGateKey(identity: ReservationGateIdentity): string {
  return 'userId' in identity ? `user:${identity.userId}` : `guest:${identity.guestEmail}`;
}

/**
 * ⭐⭐ Toma la PUERTA POR CLIENTE **dentro de la transacción `tx`**. Se libera sola al commit o al
 * rollback (`pg_advisory_xact_lock`). ⛔ Toda ruta que decida sobre reservas propias empieza por aquí,
 * ANTES de leer el estado que va a validar; y lee por el MISMO `tx` (§5.5: sin subir el nivel de
 * aislamiento — bajo READ COMMITTED la relectura ve el commit del que tenía el candado).
 */
export async function lockReservationGate(
  tx: ReservationGateLocker,
  identity: ReservationGateIdentity,
): Promise<void> {
  const key = reservationGateKey(identity);
  // `::int` explícito: Prisma vincula un `number` como `bigint`, y la firma de dos claves es (int4, int4).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${RESERVATION_GATE_NAMESPACE}::int, hashtext(${key}))`;
}

/**
 * Opciones de la transacción interactiva del checkout (§4-R.2). La transacción SOSTIENE la puerta
 * por cliente mientras (a) espera al que la tenía, (b) precia el carrito y (c) —en la sustitución—
 * cancela el PaymentIntent viejo en Stripe. El default de Prisma (5 s) es corto para eso; ninguna
 * de las tres es lenta en condiciones normales, pero un timeout aquí aborta con rollback (cero
 * escritura), nunca deja medio estado.
 */
export const RESERVATION_TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const;
