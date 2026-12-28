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

/** Vida de la compra: 15 min si aparta lugar; 60 si no hay cupo (`reservedUntil` nulo; cuenta desde `createdAt`). */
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

/** Vencida POR RELOJ (aunque su estado siga `pending`). */
export function expiredByClock(o: { reservedUntil: Date | null; createdAt: Date }, nowMs: number): boolean {
  return o.reservedUntil ? o.reservedUntil.getTime() <= nowMs : o.createdAt.getTime() + ORDER_NO_CAPACITY_MS <= nowMs;
}
