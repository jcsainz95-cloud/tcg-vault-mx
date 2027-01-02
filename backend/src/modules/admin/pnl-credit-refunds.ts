/**
 * §CREDITO-TIENDA §4/§8 — 💰 el crédito que SÍ se abonó sin que una fila «aceptada» lo cuente: fila Stripe que falló
 * después de abonar, manual cancelada y la devolución total desde el panel de Stripe (`order-refunded:`). M7 lo suma en
 * el día del abono, y se lo RESTA a la fila sucesora que lo heredó (para no contarlo dos veces). Solo lectura.
 */
import { Prisma } from '@prisma/client';
import { stripeDashboardRefundComponents } from '../../common/money';
import { PrismaService } from '../../prisma/prisma.service';
import { manualRefundChain, paymentRefundChain } from '../payments/refunds/refund-credit';

export type CreditDb = Pick<PrismaService, 'order' | 'paymentRefund' | 'manualRefund'> & Partial<Pick<PrismaService, 'storeCreditEntry'>>;

export interface RefundParts {
  amountCents: number;
  merchandiseCents: number;
  merchandiseIvaCents: number;
  shippingCents: number;
  shippingIvaCents: number;
  processingFeeCents: number;
  compensationCents: number;
}

export interface CreditOnlyRefund extends RefundParts {
  at: Date;
  orderId: string | null;
  orderItemId: string | null;
  orderAccessoryLineId: string | null;
  shipmentRequestId: string | null;
}

/** La fila que M7 ya cuenta (`submitted|succeeded` o SPEI `paid`). */
export interface CountedRefund {
  table: 'stripe' | 'spei';
  id?: string;
  creditCents?: number;
  orderId: string | null;
}

/** La parte `cents` de un desglose, en proporción; el centavo suelto queda en mercancía. */
export function partOfRefund(row: RefundParts, cents: number): RefundParts {
  // Simétrico en el signo: la reversa de un abono (SC-4) resta exactamente lo que el abono sumó.
  const f = (v: number) => (row.amountCents > 0 ? Math.sign(cents) * Math.floor((v * Math.abs(cents)) / row.amountCents) || 0 : 0);
  const shippingCents = f(row.shippingCents);
  const processingFeeCents = f(row.processingFeeCents);
  const compensationCents = f(row.compensationCents);
  return {
    amountCents: cents,
    merchandiseCents: cents - shippingCents - processingFeeCents - compensationCents,
    merchandiseIvaCents: f(row.merchandiseIvaCents),
    shippingCents,
    shippingIvaCents: f(row.shippingIvaCents),
    processingFeeCents,
    compensationCents,
  };
}

const PARTS = {
  amountCents: true,
  merchandiseCents: true,
  merchandiseIvaCents: true,
  processingFeeCents: true,
  compensationCents: true,
} as const;

/**
 * `extra`: las filas de crédito del periodo. `inherited[i]`: cuánto del `counted[i]` ya está contado por `extra` (en este
 * periodo o en otro).
 */
export async function creditOnlyRefunds(
  db: CreditDb,
  period: Prisma.DateTimeFilter | undefined,
  counted: readonly CountedRefund[],
): Promise<{ extra: CreditOnlyRefund[]; inherited: number[] }> {
  const inherited = counted.map(() => 0);
  if (!db.storeCreditEntry) return { extra: [], inherited };
  const select = { orderId: true, amountCents: true, createdAt: true, paymentRefundId: true, manualRefundId: true, idempotencyKey: true } as const;
  const inPeriod = await db.storeCreditEntry.findMany({ where: { kind: 'devolucion', ...(period ? { createdAt: period } : {}) }, select });
  const successorOrders = [...new Set(counted.filter((c) => c.creditCents && c.orderId).map((c) => c.orderId as string))];
  const ofSuccessors = successorOrders.length
    ? await db.storeCreditEntry.findMany({ where: { kind: 'devolucion', orderId: { in: successorOrders } }, select })
    : [];
  const entries = [...new Map([...inPeriod, ...ofSuccessors].map((e) => [e.idempotencyKey, e])).values()];
  if (entries.length === 0) return { extra: [], inherited };
  const orderIds = [...new Set(entries.map((e) => e.orderId).filter((x): x is string => !!x))];
  const [stripeRows, manualRows] = await Promise.all([
    db.paymentRefund.findMany({
      where: { orderId: { in: orderIds } },
      select: {
        ...PARTS, id: true, status: true, idempotencyKey: true, shippingCents: true, shippingIvaCents: true,
        orderItemId: true, orderAccessoryLineId: true, shipmentRequestId: true,
      },
    }),
    db.manualRefund.findMany({
      where: { orderId: { in: orderIds } },
      select: { ...PARTS, id: true, status: true, source: true, shipmentItemId: true, paymentRefundId: true, reissuedFromId: true },
    }),
  ]);
  const pr = new Map(stripeRows.map((r) => [r.id, r]));
  const mr = new Map(manualRows.map((m) => [m.id, m]));
  const parent = new Map(manualRows.map((m) => [m.id, m.reissuedFromId]));
  const prChain = new Map(stripeRows.map((r) => [r.id, paymentRefundChain(r)]));
  const mrChain = new Map(manualRows.map((m) => [m.id, manualRefundChain(m, prChain, parent)]));

  /** Entradas cuya fila causante NO cuenta en M7 (o que no tienen fila). */
  const orphans = entries.flatMap((e) => {
    const manual = e.manualRefundId ? mr.get(e.manualRefundId) : undefined;
    const stripe = e.paymentRefundId ? pr.get(e.paymentRefundId) : undefined;
    const dead = e.manualRefundId ? manual?.status === 'cancelled' : e.paymentRefundId ? stripe?.status === 'failed' : true;
    if (!dead) return [];
    const chain = (stripe && prChain.get(stripe.id)) ?? (manual && mrChain.get(manual.id)) ?? null;
    return [{ e, stripe, manual, chain }];
  });

  const byChain = new Map<string, number>();
  for (const o of orphans) if (o.chain) byChain.set(o.chain, (byChain.get(o.chain) ?? 0) + o.e.amountCents);
  counted.forEach((c, i) => {
    if (!c.id || !c.creditCents) return;
    const chain = c.table === 'stripe' ? prChain.get(c.id) : mrChain.get(c.id);
    const own = entries
      .filter((e) => (c.table === 'stripe' ? e.paymentRefundId === c.id && !e.manualRefundId : e.manualRefundId === c.id))
      .reduce((a, e) => a + e.amountCents, 0);
    inherited[i] = Math.min(Math.max(0, c.creditCents - own), (chain && byChain.get(chain)) || 0);
  });

  const inRange = new Set(inPeriod.map((e) => e.idempotencyKey));
  const wanted = orphans.filter((o) => inRange.has(o.e.idempotencyKey));
  const rowless = [...new Set(wanted.filter((o) => !o.stripe && !o.manual && o.e.orderId).map((o) => o.e.orderId as string))];
  const orders = rowless.length ? await db.order.findMany({ where: { id: { in: rowless } }, select: { id: true, ivaRatePct: true } }) : [];
  const ivaOf = new Map(orders.map((o) => [o.id, o.ivaRatePct]));
  const extra = wanted.map(({ e, stripe, manual }): CreditOnlyRefund => {
    const source = manual ?? stripe;
    const parts = source
      ? partOfRefund(
          { ...source, shippingCents: stripe?.shippingCents ?? 0, shippingIvaCents: stripe?.shippingIvaCents ?? 0 },
          Math.min(e.amountCents, source.amountCents),
        )
      : stripeDashboardRefundComponents(e.amountCents, ivaOf.get(e.orderId as string) ?? 0);
    const line = manual?.paymentRefundId ? pr.get(manual.paymentRefundId) : stripe;
    return {
      ...parts,
      at: e.createdAt,
      orderId: e.orderId,
      orderItemId: line?.orderItemId ?? null,
      orderAccessoryLineId: line?.orderAccessoryLineId ?? null,
      shipmentRequestId: line?.shipmentRequestId ?? null,
    };
  });
  return { extra, inherited };
}
