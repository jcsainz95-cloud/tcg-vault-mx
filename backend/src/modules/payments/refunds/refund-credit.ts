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
 *
 * ## Cadenas (una misma obligación)
 * Varias filas pueden responder a UNA obligación: la sustituta SPEI de una fila Stripe fallida, la re-emisión o la nueva
 * captura de una manual cancelada y el re-ofrecimiento de un faltante de accesorio que falló. Lo ya abonado a la cadena
 * ⛔ no se abona otra vez: la fila nueva lo HEREDA en su `creditCents` y solo se abona la diferencia
 * (`ungrantedCreditCents`). La cadena sale de columnas que ya existen ({@link paymentRefundChain}, {@link manualRefundChain}).
 */
import { Prisma } from '@prisma/client';
import { splitRefundCents } from '../../../common/store-credit';

type Db = Prisma.TransactionClient;

export interface RefundCreditContext {
  userId: string;
  totalCents: number;
  creditConsumedCents: number;
  priorCents: number;
  priorCreditCents: number;
  /** Lo ya comprometido que NO está en las filas Stripe no fallidas (manuales vivas y crédito huérfano). */
  extraRows: { amountCents: number; shippingCents: number; processingFeeCents: number }[];
  /** Por cadena pedida en `reclaim`: el crédito ya abonado que la fila nueva hereda (no cuenta en `R`/`C`). */
  inherited: Map<string, number>;
}

export interface RefundSplit {
  creditCents: number;
  /** Lo que NO es crédito: tarjeta (Stripe) o transferencia (SPEI). */
  cardCents: number;
}

/** (b) — bitácora de la orden: Stripe ya devolvió TODO el cargo de una compra con crédito (la escribe `charge.refunded`). */
export const CHARGE_FULLY_REFUNDED_ACTION = 'store_credit.charge_fully_refunded';

/** Faltante de accesorio de un retiro: todas las filas de UNA asignación (cualquier intento) son la misma obligación. */
export function paymentRefundChain(row: { id: string; idempotencyKey?: string | null }): string {
  const m = /^vacc-wmissing:([^:]+):/.exec(row.idempotencyKey ?? '');
  return m ? `vacc:${m[1]}` : `pr:${row.id}`;
}

export interface ChainManualRow {
  id: string;
  source?: string | null;
  shipmentItemId?: string | null;
  paymentRefundId?: string | null;
  reissuedFromId?: string | null;
}

/** La línea de retiro de un `withdrawal_delivered` (capturar de nuevo tras cancelar es la misma obligación). */
export const withdrawalChain = (shipmentItemId: string): string => `wd:${shipmentItemId}`;

export function manualRefundChain(m: ChainManualRow, paymentRefunds: Map<string, string>, parent: Map<string, string | null>): string {
  if (m.paymentRefundId) return paymentRefunds.get(m.paymentRefundId) ?? `pr:${m.paymentRefundId}`;
  if (m.source === 'withdrawal_delivered' && m.shipmentItemId) return withdrawalChain(m.shipmentItemId);
  return `mr:${rootOf(m.id, parent)}`;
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

/** Todo lo de una orden con crédito, agrupado por cadena. */
async function chainLedger(db: Db, orderId: string) {
  const [stripeRows, manualRows, entries] = await Promise.all([
    db.paymentRefund.findMany({ where: { orderId }, select: { id: true, idempotencyKey: true, status: true, amountCents: true, creditCents: true } }),
    db.manualRefund.findMany({
      where: { orderId },
      select: {
        id: true, status: true, source: true, shipmentItemId: true, amountCents: true, creditCents: true,
        paymentRefundId: true, reissuedFromId: true,
      },
    }),
    db.storeCreditEntry.findMany({
      where: { orderId, kind: 'devolucion' },
      select: { idempotencyKey: true, amountCents: true, paymentRefundId: true, manualRefundId: true },
    }),
  ]);
  const parent = new Map(manualRows.map((m) => [m.id, m.reissuedFromId]));
  const prChain = new Map(stripeRows.map((r) => [r.id, paymentRefundChain(r)]));
  const mrChain = new Map(manualRows.map((m) => [m.id, manualRefundChain(m, prChain, parent)]));
  const liveStripe = stripeRows.filter((r) => r.status !== 'failed').map((r) => ({ ...r, chain: prChain.get(r.id) as string }));
  const liveManual = manualRows.filter((m) => m.status !== 'cancelled').map((m) => ({ ...m, chain: mrChain.get(m.id) as string }));
  const granted = new Map<string, number>();
  for (const e of entries) {
    const chain =
      (e.paymentRefundId ? prChain.get(e.paymentRefundId) : undefined) ??
      (e.manualRefundId ? mrChain.get(e.manualRefundId) : undefined) ??
      `entry:${e.idempotencyKey}`;
    granted.set(chain, (granted.get(chain) ?? 0) + e.amountCents);
  }
  /** Lo que de cada cadena abonaron (neto de reversas) filas MANUALES. */
  const grantedByManual = new Map<string, number>();
  for (const e of entries) {
    const chain = e.manualRefundId ? mrChain.get(e.manualRefundId) : undefined;
    if (chain) grantedByManual.set(chain, (grantedByManual.get(chain) ?? 0) + e.amountCents);
  }
  return { liveStripe, liveManual, granted, grantedByManual, mrChain };
}

/**
 * SC-4 — al cancelar una manual (ya `cancelled` en esta tx): lo que hay que retirar (`reverseCents`) = lo que las manuales de
 * su cadena abonaron y ninguna fila viva representa. Lo que abonó la fila Stripe fallida que sustituía no se toca.
 */
export async function manualChainCredit(db: Db, orderId: string, manualRefundId: string): Promise<{ grantedCents: number; reverseCents: number }> {
  const { liveStripe, liveManual, granted, grantedByManual, mrChain } = await chainLedger(db, orderId);
  const chain = mrChain.get(manualRefundId);
  if (chain === undefined) return { grantedCents: 0, reverseCents: 0 };
  const grantedCents = granted.get(chain) ?? 0;
  const others = [...liveStripe, ...liveManual].filter((r) => r.chain === chain && r.id !== manualRefundId).reduce((a, r) => a + r.creditCents, 0);
  return { grantedCents, reverseCents: Math.max(0, Math.min(grantedByManual.get(chain) ?? 0, grantedCents - others)) };
}

/**
 * Lo que falta por abonar de una fila YA escrita: su `creditCents` menos lo que su cadena abonó y ninguna OTRA fila viva
 * representa. Fila normal sin abonar ⇒ todo; repetida o heredera ⇒ 0 (o solo la diferencia).
 */
export async function ungrantedCreditCents(db: Db, orderId: string, row: { id: string; creditCents: number }): Promise<number> {
  const { liveStripe, liveManual, granted } = await chainLedger(db, orderId);
  const live = [...liveStripe, ...liveManual];
  const chain = live.find((r) => r.id === row.id)?.chain;
  if (chain === undefined) return row.creditCents;
  const others = live.filter((r) => r.chain === chain && r.id !== row.id).reduce((a, r) => a + r.creditCents, 0);
  return Math.max(0, row.creditCents - Math.max(0, (granted.get(chain) ?? 0) - others));
}

/**
 * Con `lock`, toma `Order FOR UPDATE` (solo si la orden lleva crédito): quien crea una fila reparte bajo el mismo candado.
 * `reclaim`: cadenas para las que se va a crear la fila sucesora (ver `inherited`).
 */
export async function refundCreditContext(
  db: Db,
  orderId: string,
  opts: { lock?: boolean; reclaim?: readonly string[] } = {},
): Promise<RefundCreditContext | null> {
  // `?.`: los dobles de las suites unitarias no modelan `Order`; en producción siempre existe.
  const head = await db.order?.findUnique?.({ where: { id: orderId }, select: { creditAppliedCents: true } });
  if (!head?.creditAppliedCents) return null;
  if (opts.lock) await db.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { userId: true, totalCents: true } });
  const [hold, { liveStripe, liveManual, granted }] = await Promise.all([
    db.storeCreditHold.findUnique({ where: { orderId }, select: { status: true, amountCents: true } }),
    chainLedger(db, orderId),
  ]);
  const liveCredit = new Map<string, number>();
  for (const r of [...liveStripe, ...liveManual]) liveCredit.set(r.chain, (liveCredit.get(r.chain) ?? 0) + r.creditCents);
  const inherited = new Map<string, number>();
  let orphanCents = 0;
  for (const [chain, cents] of granted) {
    const orphan = Math.max(0, cents - (liveCredit.get(chain) ?? 0));
    if (opts.reclaim?.includes(chain)) inherited.set(chain, orphan);
    else orphanCents += orphan;
  }
  const extraRows = [
    ...liveManual.map((m) => ({ amountCents: m.amountCents, shippingCents: 0, processingFeeCents: 0 })),
    ...(orphanCents > 0 ? [{ amountCents: orphanCents, shippingCents: 0, processingFeeCents: 0 }] : []),
  ];
  const sum = (rows: { amountCents: number }[]) => rows.reduce((a, r) => a + r.amountCents, 0);
  const credit = (rows: { creditCents: number }[]) => rows.reduce((a, r) => a + r.creditCents, 0);
  return {
    userId: order.userId as string,
    totalCents: order.totalCents,
    creditConsumedCents: hold?.status === 'consumed' ? hold.amountCents : 0,
    priorCents: sum(liveStripe) + sum(extraRows),
    priorCreditCents: credit(liveStripe) + credit(liveManual) + orphanCents,
    extraRows,
    inherited,
  };
}

/**
 * Reparte varios montos SEGUIDOS de la misma orden (p. ej. fila Stripe + excedente SPEI de un caso): cada uno cuenta como
 * «ya comprometido» para el siguiente. `null` (orden sin crédito) ⇒ todo tarjeta/SPEI. `chains[i]` (si la fila sucede a
 * otra): su parte en crédito es al menos lo heredado, que ya está en el saldo.
 */
export function splitSequence(
  ctx: RefundCreditContext | null,
  amounts: readonly number[],
  chains: readonly (string | null)[] = [],
): RefundSplit[] {
  let R = ctx?.priorCents ?? 0;
  let C = ctx?.priorCreditCents ?? 0;
  return amounts.map((amountCents, i) => {
    if (!ctx || amountCents <= 0) return { creditCents: 0, cardCents: amountCents };
    const s = splitRefundCents({
      totalCents: ctx.totalCents,
      creditConsumedCents: ctx.creditConsumedCents,
      priorCents: R,
      priorCreditCents: C,
      amountCents,
    });
    const chain = chains[i];
    const inherited = chain ? (ctx.inherited.get(chain) ?? 0) : 0;
    const creditCents = Math.max(s.creditCents, Math.min(inherited, amountCents));
    R += amountCents;
    C += creditCents;
    return { creditCents, cardCents: amountCents - creditCents };
  });
}
