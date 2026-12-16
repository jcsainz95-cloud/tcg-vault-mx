/**
 * ⭐ v1.80.2 (§M4-SHIP.16) — UN cuerpo, DOS superficies: el estado PÚBLICO de un pedido (`§4-G.5` entero, incluida
 * la regla v1.80 «reembolsado» de §M4-SHIP.10) y el envío VIGENTE. Lo usan `POST /orders/guest/track` **y**
 * `GET /orders/:orderId` (y la lista). ⛔ Ninguna segunda tabla de mapeo: PO-3 mide la paridad de las dos superficies.
 *
 * `chargeback` NO se nombra hacia el invitado (`en_revision`): decir «contracargo» en una vista sin autenticar da
 * información operativa. `refunded` sí se nombra (el comprador ya lo sabe por su banco).
 */
import { OrderStatus, Prisma, ShipmentStatus } from '@prisma/client';
import { GuestOrderPublicStatus } from './guest-checkout.constants';

/** Las filas del libro que cuentan como «devuelto por Stripe» (§M4-SHIP.10): `submitted|succeeded`. */
export function refundedCentsOf(rows: { status: string; amountCents: number }[]): number {
  return rows.filter((r) => r.status === 'submitted' || r.status === 'succeeded').reduce((a, r) => a + r.amountCents, 0);
}

/**
 * ESPEJO `_4` §4.1 (excepción del dueño 2026-12-15): lo devuelto que ve el CLIENTE/INVITADO cuenta SOLO `succeeded`
 * (una fila `submitted` delata un faltante en curso). El panel sigue con `refundedCentsOf` (`submitted|succeeded`).
 */
export function customerRefundedCentsOf(rows: { status: string; amountCents: number }[]): number {
  return rows.filter((r) => r.status === 'succeeded').reduce((a, r) => a + r.amountCents, 0);
}

/**
 * ESPEJO `_4` §4.5a (QA R3, BWA-88): un pedido directo sin salida cuyo dinero de faltantes (`order_remaining` o `item_missing`) aún NO es todo `succeeded`
 * (`requested|submitted|failed`) NO muestra el envío cancelado: el cliente lo ve «en preparación». UNA función decide para
 * pedido, lista, envío e invitado. El panel no la usa.
 */
export function orderRemainingPendingOf(refunds: readonly { kind: string; status: string }[] | null | undefined): boolean {
  // BWA-93: cuenta TODO el dinero de faltantes (`order_remaining` y `item_missing`): mientras CUALQUIERA no sea `succeeded`
  // (resto 0 sin fila `order_remaining`, caso mixto) el cliente sigue viendo «en preparación». Una carta/línea tiene una sola fila
  // (`orderItemId` único; el reintento reutiliza la fila), así que «alguna no `succeeded`» no se queda pegada tras un reintento.
  const rows = (refunds ?? []).filter((r) => r.kind === 'order_remaining' || r.kind === 'item_missing');
  return rows.some((r) => r.status !== 'succeeded');
}

/** Estado de envío que ve el cliente: un `cancelado` por faltante total aún sin dinero devuelto se proyecta como el previo a la cancelación (`picking`). */
export function customerShipmentStatusOf(status: ShipmentStatus, orderRemainingPending: boolean, cancelReason: string | null | undefined = null): ShipmentStatus {
  // Solo el cierre por faltante (`cancelado` SIN motivo; el reembolso total/contracargo ponen `emptied_by_*`) se oculta.
  return orderRemainingPending && status === 'cancelado' && !cancelReason ? 'picking' : status;
}

export function publicStatus(
  orderStatus: OrderStatus,
  shipmentStatus?: ShipmentStatus | null,
  money?: { refundedCents: number; totalCents: number },
): GuestOrderPublicStatus {
  // ⭐ v1.80 (§M4-SHIP.10) — la regla ANTES de la tabla: todo devuelto ⇒ `reembolsado`, sin mirar el envío. Cubre el
  // hueco de «todas las cartas faltaron»: el envío queda `cancelado` y, hasta el `charge.refunded`, la fila
  // `settled + cancelado` decía `en_revision` a quien acaba de recibir el correo de reembolso. Un reembolso PARCIAL
  // no cambia el estado público: se ve por carta (`items[].refund`).
  if (money && money.totalCents > 0 && money.refundedCents >= money.totalCents) return 'reembolsado';
  switch (orderStatus) {
    case 'pending':
      return 'pendiente_pago';
    case 'failed':
      return 'cancelado';
    case 'refunded':
      return 'reembolsado';
    case 'chargeback':
      return 'en_revision';
    case 'settled':
      break;
  }
  switch (shipmentStatus) {
    case 'solicitado':
    case 'picking':
      return 'preparando';
    case 'guia':
      return 'guia';
    case 'enviado':
      return 'enviado';
    case 'entregado':
      return 'entregado';
    case 'cancelado':
      return 'en_revision';
    default:
      // Ventana entre el webhook y la creación del envío.
      return 'pagado';
  }
}

/**
 * Envío VIGENTE del pedido (ordenados por `requestedAt` desc): el más reciente no cancelado; si todos están
 * cancelados, el más reciente. Cubre la re-expedición. Invariante de aplicación: a lo más un envío ACTIVO por orden.
 */
export function activeShipment<T extends { status: ShipmentStatus }>(shipments: T[]): T | undefined {
  return shipments.find((s) => s.status !== 'cancelado') ?? shipments[0];
}

/**
 * ⭐ v1.116 (§4-G.9c, §M4-SHIP.19.20.1 «lo que ve el cliente») — LA dirección que el pedido enseña al cliente: la del envío
 * VIGENTE si tiene snapshot (la que el operador pudo corregir), si no la que se capturó al pagar. Una sola función para el
 * seguimiento del invitado (`guest-checkout.service.ts`) y para el paso a la libreta al reclamar (`order-claim.service.ts`).
 * `shipments` ordenados por `requestedAt` desc (contrato de `activeShipment`). Sin dirección ⇒ `null`.
 */
export function customerAddressSnapshotOf(
  order: { shippingAddressSnapshot: Prisma.JsonValue | null },
  shipments: { status: ShipmentStatus; addressSnapshot?: Prisma.JsonValue | null }[],
): Prisma.JsonValue | null {
  return activeShipment(shipments)?.addressSnapshot ?? order.shippingAddressSnapshot ?? null;
}

/** v1.82 (§PNL.2): cuándo se reembolsó la carta — al preparar (no salió) o tras la entrega (no llegó / llegó mal). */
export type ClientRefundKind = 'missing_at_prep' | 'after_delivery';

/**
 * `items[].refund` del CLIENTE/INVITADO (§M4-SHIP.10): solo filas `succeeded` (espejo `_4` §4.1); ⛔ sin actor, `failureCode` ni
 * componentes. 💰 v1.82 (§PNL.2, aditivo): `kind` (`item_delivered` ⇒ `after_delivery`; el resto ⇒ `missing_at_prep`) y
 * `reason` = `MissingReason | ShippedRefundReason` (el motivo de entrega manda si existe).
 */
export function clientRefundOf(
  r:
    | {
        status: string;
        // Opcionales en el TIPO (un llamador declara la fila a mano, `guest-checkout.service.ts:615`); en runtime
        // todos pasan la fila entera (`include: { refund: true }`), así que llegan.
        kind?: string | null;
        amountCents: number;
        missingReason: string | null;
        deliveredReason?: string | null;
        submittedAt: Date | null;
        succeededAt: Date | null;
      }
    | null
    | undefined,
): { kind?: ClientRefundKind; amountCents: number; reason?: string | null; refundedAt: string | null } | null {
  // ESPEJO `_4` §4.1: solo `succeeded` (⛔ `submitted` = faltante en curso) y ⛔ ni `kind` ni razón de un faltante al preparar.
  if (!r || r.status !== 'succeeded') return null;
  const refundedAt = (r.succeededAt ?? r.submittedAt)?.toISOString() ?? null;
  if (r.kind !== 'item_delivered') return { amountCents: r.amountCents, refundedAt };
  return { kind: 'after_delivery', amountCents: r.amountCents, reason: r.deliveredReason ?? r.missingReason, refundedAt };
}
