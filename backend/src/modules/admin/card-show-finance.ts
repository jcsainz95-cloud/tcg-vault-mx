/**
 * card-show-finance.ts — §CARDSHOW-BOLETOS E4 (anexo `API_CONTRACT_CARDSHOW_E4_FINANZAS.md`): el Card Show de un periodo para
 * el estado de resultados y el IVA. Va FUERA de `pnl()` (§4): lo llaman `pnlReport` e `ivaReport`. Solo lee lo guardado (nunca
 * Stripe en vivo), en centavos enteros, así que da lo mismo se lea cuando se lea (salvo una comisión que aún no llegaba).
 *
 * La fecha de cada peso (§2): venta y comisión, `paidAt`; devolución o disputa, `refundedAt` (topada por compra); pago no
 * honrado, solo su comisión en su primer reembolso `auto`; mesas, patrocinios y gastos, `paidAt`; faltante, `closedAt`.
 * Un evento legado nunca suma.
 */
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { taxBaseCentsOf } from '../../common/money';
import { cappedReturns } from '../card-show/eventos/refund-cap.util';
import { makeStripeCostOf } from './pnl-core';

/** §3: mesas y patrocinios no guardan IVA; 16 fijo (⛔ no el dial: reescribiría meses pasados). Igual si una compra no lo trae. */
const CARD_SHOW_IVA_PCT = 16;
const ivaInside = (cents: number): number => cents - taxBaseCentsOf(cents, CARD_SHOW_IVA_PCT);

export interface CardShowLine {
  passCents: number;
  ticketsCardCents: number;
  ticketsCashCents: number;
  tablesCents: number;
  sponsorshipsCents: number;
  refundsCents: number;
  shortfallCents: number;
  grossCents: number;
  ivaCents: number;
  incomeCents: number;
  expensesCents: number;
  cardFeeCents: number;
  cardFeeEstimatedOrders: number;
  cardFeeEstimatedCents: number;
  resultCents: number;
}

/** Un renglón del CSV de IVA (§3): `ref,ivaCents,status`. */
export interface CardShowIvaRow {
  ref: string;
  ivaCents: number;
  status: 'card_show' | 'card_show_refund' | 'card_show_table' | 'card_show_sponsorship';
}

export interface CardShowFinance {
  line: CardShowLine;
  iva: { ivaCollectedCents: number; ivaRefundedCents: number; ivaNetCents: number };
  ivaRows: CardShowIvaRow[];
}

/** El mismo filtro que `range()` entrega a Prisma (`gte`+`lt` con días MX, `gte`/`lte` con ISO), para las filas ya leídas. */
function inPeriod(d: Date, p?: Prisma.DateTimeFilter): boolean {
  if (!p) return true;
  const t = d.getTime();
  if (p.gte !== undefined && t < new Date(p.gte).getTime()) return false;
  if (p.lt !== undefined && t >= new Date(p.lt).getTime()) return false;
  if (p.lte !== undefined && t > new Date(p.lte).getTime()) return false;
  return true;
}

export async function cardShowFinance(db: PrismaService, period?: Prisma.DateTimeFilter): Promise<CardShowFinance> {
  const event = { isLegacy: false };
  const paidAt = period ?? { not: null };
  const [orders, tables, sponsorships, expenses, cuts] = await Promise.all([
    // Cobradas en el periodo o con alguna devolución en él; de cada una, TODAS sus filas (el tope es por acumulado).
    db.cardShowTicketOrder.findMany({
      where: { event, OR: [{ paidAt }, { refunds: { some: period ? { refundedAt: period } : {} } }] },
      select: {
        number: true,
        kind: true,
        paymentMethod: true,
        totalCents: true,
        paidAt: true,
        ivaCents: true,
        stripeFeeCents: true,
        stripePaymentIntentId: true,
        refunds: { select: { id: true, source: true, amountCents: true, refundedAt: true, reversedAt: true } },
      },
      orderBy: { number: 'asc' },
    }),
    db.cardShowTable.findMany({ where: { event, paidAt }, select: { number: true, priceCents: true, event: { select: { slug: true } } }, orderBy: [{ paidAt: 'asc' }, { id: 'asc' }] }),
    db.cardShowSponsorship.findMany({ where: { event, paidAt }, select: { id: true, amountCents: true }, orderBy: [{ paidAt: 'asc' }, { id: 'asc' }] }),
    db.cardShowExpense.findMany({ where: { event, paidAt }, select: { paidCents: true } }),
    db.cardShowCashCut.findMany({ where: { event, ...(period ? { closedAt: period } : {}) }, select: { expectedCents: true, countedCents: true } }),
  ]);

  const line: CardShowLine = {
    passCents: 0,
    ticketsCardCents: 0,
    ticketsCashCents: 0,
    tablesCents: 0,
    sponsorshipsCents: 0,
    refundsCents: 0,
    shortfallCents: 0,
    grossCents: 0,
    ivaCents: 0,
    incomeCents: 0,
    expensesCents: 0,
    cardFeeCents: 0,
    cardFeeEstimatedOrders: 0,
    cardFeeEstimatedCents: 0,
    resultCents: 0,
  };
  const ivaRows: CardShowIvaRow[] = [];
  let ivaCollectedCents = 0;
  let ivaRefundedCents = 0;
  const collect = (ref: string, ivaCents: number, status: CardShowIvaRow['status']) => {
    ivaCollectedCents += ivaCents;
    ivaRows.push({ ref, ivaCents, status });
  };

  const estimate = { orders: 0, cents: 0 };
  const stripeCostOf = makeStripeCostOf(db, estimate);
  const addFee = async (o: (typeof orders)[number]) => {
    if (o.paymentMethod === 'cash') return;
    line.cardFeeCents += await stripeCostOf({
      feeConvention: 'FEE_INCLUDED',
      stripeFeeCents: o.stripeFeeCents,
      processingFeeCents: 0,
      totalCents: o.totalCents,
      stripePaymentIntentId: o.stripePaymentIntentId,
    });
  };

  for (const o of orders) {
    if (!o.paidAt) {
      // Pago no honrado: ni ingreso, ni IVA, ni devolución (tampoco su disputa). Solo lo que costó.
      const first = o.refunds.filter((r) => r.source === 'auto').sort((a, b) => a.refundedAt.getTime() - b.refundedAt.getTime())[0];
      if (first && inPeriod(first.refundedAt, period)) await addFee(o);
      continue;
    }
    const iva = o.ivaCents ?? ivaInside(o.totalCents);
    if (inPeriod(o.paidAt, period)) {
      if (o.kind === 'pass') line.passCents += o.totalCents;
      else if (o.paymentMethod === 'cash') line.ticketsCashCents += o.totalCents;
      else line.ticketsCardCents += o.totalCents;
      collect(o.number, iva, 'card_show');
      await addFee(o);
    }
    for (const r of cappedReturns(o.totalCents, o.refunds)) {
      if (!r.cents || !inPeriod(r.row.refundedAt, period)) continue;
      // Por acumulado: lo devuelto en total deja exactamente el IVA de la compra.
      const part = Math.round((iva * r.afterCents) / o.totalCents) - Math.round((iva * r.beforeCents) / o.totalCents);
      line.refundsCents += r.cents;
      ivaRefundedCents += part;
      ivaRows.push({ ref: o.number, ivaCents: -part, status: 'card_show_refund' });
    }
  }
  for (const t of tables) {
    line.tablesCents += t.priceCents;
    collect(`mesa:${t.event.slug}:${t.number}`, ivaInside(t.priceCents), 'card_show_table');
  }
  for (const s of sponsorships) {
    line.sponsorshipsCents += s.amountCents;
    collect(`patrocinio:${s.id}`, ivaInside(s.amountCents), 'card_show_sponsorship');
  }
  for (const x of expenses) line.expensesCents += x.paidCents ?? 0;
  for (const c of cuts) line.shortfallCents += Math.max(0, c.expectedCents - c.countedCents);

  line.cardFeeEstimatedOrders = estimate.orders;
  line.cardFeeEstimatedCents = estimate.cents;
  line.grossCents =
    line.passCents + line.ticketsCardCents + line.ticketsCashCents + line.tablesCents + line.sponsorshipsCents - line.refundsCents - line.shortfallCents;
  line.ivaCents = ivaCollectedCents - ivaRefundedCents;
  line.incomeCents = line.grossCents - line.ivaCents;
  line.resultCents = line.incomeCents - line.expensesCents - line.cardFeeCents;
  return { line, iva: { ivaCollectedCents, ivaRefundedCents, ivaNetCents: line.ivaCents }, ivaRows };
}
