/**
 * refund-credit.ts — 💰 §CREDITO-TIENDA §4: lo que hay que LEER de una orden pagada con crédito antes de repartir un
 * reembolso entre tarjeta/SPEI y crédito. La aritmética NO vive aquí: es `splitRefundCents` (`common/store-credit.ts`).
 *
 * Una orden sin crédito (`creditAppliedCents = 0`) devuelve `null` sin tomar candados ni leer nada más: su reembolso es el
 * de siempre (criterio 1).
 *
 *  - `K` = crédito CONSUMIDO (apartado liberado o sin apartado ⇒ 0).
 *  - `R`/`C` = filas Stripe no fallidas + manuales vivas + crédito YA ABONADO que ninguna fila viva representa (fila
 *    fallida después de abonar, cadena manual cancelada, devolución total desde el panel de Stripe).
 */
import { Prisma } from '@prisma/client';
import { splitRefundCents } from '../../../common/store-credit';
import { storeCreditKeys } from '../../store-credit/store-credit.service';

type Db = Prisma.TransactionClient;

export interface RefundCreditContext {
  userId: string;
  totalCents: number;
  creditConsumedCents: number;
  priorCents: number;
  priorCreditCents: number;
  /** Lo ya comprometido que NO está en las filas Stripe no fallidas (manuales vivas y crédito huérfano). */
  extraRows: { amountCents: number; shippingCents: number; processingFeeCents: number }[];
}

export interface RefundSplit {
  creditCents: number;
  /** Lo que NO es crédito: tarjeta (Stripe) o transferencia (SPEI). */
  cardCents: number;
}

/** La raíz de una cadena de re-emisiones (`mrefund:<id de la primera>`). */
function rootOf(id: string, parent: Map<string, string | null>): string {
  let cur = id;
  for (let i = 0; i < parent.size; i += 1) {
    const up = parent.get(cur);
    if (!up) break;
    cur = up;
  }
  return cur;
}

/**
 * Con `lock`, toma `Order FOR UPDATE` (solo si la orden lleva crédito): quien crea una fila reparte bajo el mismo candado.
 */
export async function refundCreditContext(db: Db, orderId: string, opts: { lock?: boolean } = {}): Promise<RefundCreditContext | null> {
  // `?.`: los dobles de las suites unitarias no modelan `Order`; en producción siempre existe.
  const head = await db.order?.findUnique?.({ where: { id: orderId }, select: { creditAppliedCents: true } });
  if (!head?.creditAppliedCents) return null;
  if (opts.lock) await db.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { userId: true, totalCents: true } });
  const [hold, stripeRows, manualRows, entries] = await Promise.all([
    db.storeCreditHold.findUnique({ where: { orderId }, select: { status: true, amountCents: true } }),
    db.paymentRefund.findMany({ where: { orderId, status: { not: 'failed' } }, select: { id: true, amountCents: true, creditCents: true } }),
    db.manualRefund.findMany({
      where: { orderId },
      select: { id: true, status: true, amountCents: true, creditCents: true, paymentRefundId: true, reissuedFromId: true },
    }),
    db.storeCreditEntry.findMany({ where: { orderId, kind: 'devolucion' }, select: { idempotencyKey: true, amountCents: true } }),
  ]);
  const parent = new Map(manualRows.map((m) => [m.id, m.reissuedFromId]));
  const live = manualRows.filter((m) => m.status !== 'cancelled');
  const represented = new Set<string>([
    ...stripeRows.map((r) => storeCreditKeys.paymentRefund(r.id)),
    ...live.map((m) => (m.paymentRefundId ? storeCreditKeys.paymentRefund(m.paymentRefundId) : storeCreditKeys.manualRefund(rootOf(m.id, parent)))),
  ]);
  const orphanCents = entries.filter((e) => !represented.has(e.idempotencyKey)).reduce((a, e) => a + e.amountCents, 0);
  const extraRows = [
    ...live.map((m) => ({ amountCents: m.amountCents, shippingCents: 0, processingFeeCents: 0 })),
    ...(orphanCents > 0 ? [{ amountCents: orphanCents, shippingCents: 0, processingFeeCents: 0 }] : []),
  ];
  const sum = (rows: { amountCents: number }[]) => rows.reduce((a, r) => a + r.amountCents, 0);
  const credit = (rows: { creditCents: number }[]) => rows.reduce((a, r) => a + r.creditCents, 0);
  return {
    userId: order.userId as string,
    totalCents: order.totalCents,
    creditConsumedCents: hold?.status === 'consumed' ? hold.amountCents : 0,
    priorCents: sum(stripeRows) + sum(extraRows),
    priorCreditCents: credit(stripeRows) + credit(live) + orphanCents,
    extraRows,
  };
}

/**
 * Reparte varios montos SEGUIDOS de la misma orden (p. ej. fila Stripe + excedente SPEI de un caso): cada uno cuenta como
 * «ya comprometido» para el siguiente. `null` (orden sin crédito) ⇒ todo tarjeta/SPEI.
 */
export function splitSequence(ctx: RefundCreditContext | null, amounts: readonly number[]): RefundSplit[] {
  let R = ctx?.priorCents ?? 0;
  let C = ctx?.priorCreditCents ?? 0;
  return amounts.map((amountCents) => {
    if (!ctx || amountCents <= 0) return { creditCents: 0, cardCents: amountCents };
    const s = splitRefundCents({
      totalCents: ctx.totalCents,
      creditConsumedCents: ctx.creditConsumedCents,
      priorCents: R,
      priorCreditCents: C,
      amountCents,
    });
    R += amountCents;
    C += s.creditCents;
    return s;
  });
}
