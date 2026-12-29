/**
 * card-show-order-lock.util.ts — §CARDSHOW-BOLETOS: EL candado de las compras, el mismo para crear una compra y para cambiar su
 * estado (cobro, pago tardío, vencimiento, reembolso, disputa). Se usa como PRIMERA sentencia de una transacción serializable:
 * `SHARE ROW EXCLUSIVE` choca consigo mismo (van de una en una) y `LOCK TABLE` no toma la foto, así que quien esperó lee lo que
 * el anterior confirmó. ⛔ Ninguna llamada a Stripe mientras se tiene.
 */
import { Prisma } from '@prisma/client';
import { runSerializable, SerializableTxRunner } from '../../../common/serializable-retry';

/** Espera por el candado en una ráfaga (cada transacción tarda milisegundos). */
const TX_LIMITS = { maxWait: 15_000, timeout: 30_000 };

/** Vida de la compra: 15 min si aparta lugar (o va sin apartado por §12.1); 60 si no hay cupo (`reservedUntil` nulo; cuenta desde `createdAt`). */
export const ORDER_HOLD_MS = 15 * 60_000;
export const ORDER_NO_CAPACITY_MS = 60 * 60_000;

/**
 * Corre `fn` bajo el candado de las compras. `fn` puede re-ejecutarse (conflicto de serialización): solo `tx.*` y funciones puras.
 */
export function inCardShowOrdersTx<T>(prisma: SerializableTxRunner, label: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return runSerializable(
    prisma,
    async (tx) => {
      await tx.$executeRaw`LOCK TABLE "CardShowTicketOrder" IN SHARE ROW EXCLUSIVE MODE`;
      return fn(tx);
    },
    { label: `card-show.order.${label}`, ...TX_LIMITS },
  );
}

/** §12.1 a): máximo por correo, de boletos por evento y de pases por temporada (regla del dueño, 2026-12-29). */
export const ACCOUNT_LIMIT = 5;
/** §12.1 b): piso de `H`, lo más que puede estar apartado sin pagar: max(⌊R/2⌋, 20). */
export const HOLD_FLOOR = 20;

/**
 * §12.1 b): lo que cabe sin pagar. `R` = cupo − vendidos; `H` = max(⌊R/2⌋, 20). `hold` ⇒ aparta; `onPayment` ⇒ se vende sin
 * apartado (el lugar se asigna al pagar); `soldOut`.
 */
export function placeFor(capacity: number, sold: number, held: number, mine: number): 'hold' | 'onPayment' | 'soldOut' {
  const r = capacity - sold;
  if (held + mine <= Math.min(Math.max(Math.floor(r / 2), HOLD_FLOOR), r)) return 'hold';
  return r > HOLD_FLOOR && mine <= r ? 'onPayment' : 'soldOut';
}

/** «Compra sin apartado» (§12.1 b): marca sin columna, `reservedUntil = createdAt`. */
export function isOnPayment(o: { reservedUntil: Date | null; createdAt: Date }): boolean {
  return o.reservedUntil !== null && o.reservedUntil.getTime() === o.createdAt.getTime();
}

/** Vencida POR RELOJ (aunque su estado siga `pending`). */
export function expiredByClock(o: { reservedUntil: Date | null; createdAt: Date }, nowMs: number): boolean {
  return o.reservedUntil ? o.reservedUntil.getTime() <= nowMs : o.createdAt.getTime() + ORDER_NO_CAPACITY_MS <= nowMs;
}
