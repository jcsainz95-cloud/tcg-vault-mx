/**
 * pnl-lines.ts — 💰 §REPORTES-CEO F2b (API_CONTRACT_REPORTES §3): el P&L de M7 repartido por LÍNEA DE NEGOCIO
 * (sellado · raw · gradeadas · accesorios · `unassigned` = «Sin línea»).
 *
 * ⛔ No inventa una cifra: lee los MISMOS conjuntos, con los MISMOS predicados y helpers de `common/money.ts`, que `pnlBuckets`
 * (`pnl-core.ts`) y reparte cada monto de un pedido entre las partidas de ESE pedido con la regla única de mayor residuo
 * (`pnl-allocation.ts`). Cada pedido se reparte por sí solo ⇒ la suma por línea y por periodo es exacta, y
 *   Σ(5 líneas) = total  y  total.contributionCents == profitCents del P&L plano del mismo rango (candado, sin condición).
 *
 * Qué va a dónde (contrato §3):
 *  - directo a su partida: costo de lo vendido (pieza ⇒ su `productType`; renglón de accesorio ⇒ `accessory`); reembolso con
 *    `orderItemId` ⇒ la línea de esa pieza; con `orderAccessoryLineId` ⇒ `accessory`;
 *  - por `cobrado` (todo lo demás del pedido): ingreso sin IVA, comisión de pago, envío cobrado, envío/ajustes de sus
 *    `ShipmentRequest` con `orderId`, y los reembolsos de pedido completo/resto;
 *  - descuento: por `unitDiscountCents × cantidad` (si todo es 0 ⇒ por `cobrado`);
 *  - `unassigned`: lo que no nace de un pedido de venta (retiros de bóveda, reembolsos sin pedido, buylist).
 * Una partida es cada `OrderItem` y cada `OrderAccessoryLine` del pedido (cualquier `status`: el `subtotalCents` las incluye).
 */
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  ivaIsIncluded,
  netRevenueCents,
  netShippingCostCents,
  netShippingRevenueCents,
  shipmentNetRevenueCents,
  taxBaseCentsOf,
} from '../../common/money';
import { OUTBOUND_ONLY } from '../shipments/label-subject';
import { accessoryCogsCents, buylistRowsInPeriod, makeStripeCostOf, refundRowsInPeriod } from './pnl-core';
import { isSkydropxInbound, retainedShippingFeeCents, skydropxInboundGuideCostCents } from './pnl-buylist';
import { allocateLargestRemainder, bpsOf, LineKey, PNL_LINES, Weighted } from './pnl-allocation';

type LinesDb = Pick<
  PrismaService,
  'order' | 'orderItem' | 'configSetting' | 'shipmentRequest' | 'shipmentCostAdjustment' | 'paymentRefund' | 'manualRefund' | 'sellRequest'
> & Partial<Pick<PrismaService, 'storeCreditEntry' | 'card' | 'sealedProduct'>>;

/** Acumulador de una línea en un cubo (centavos enteros). */
export interface LineAcc {
  grossSalesCents: number;
  discountsCents: number;
  /** Mercancía neta devuelta + comisión de pago devuelta + compensaciones (el envío devuelto resta de `shippingResultCents`). */
  refundsCents: number;
  cogsCents: number;
  paymentFeeCents: number;
  /** Con signo: + = el envío dejó ganancia. Incluye, en `unassigned`, la tarifa retenida y la guía de entrada del buylist. */
  shippingResultCents: number;
}
export type LineSet = Record<LineKey, LineAcc>;

export const zeroAcc = (): LineAcc => ({ grossSalesCents: 0, discountsCents: 0, refundsCents: 0, cogsCents: 0, paymentFeeCents: 0, shippingResultCents: 0 });
export const zeroLineSet = (): LineSet => ({ sealed: zeroAcc(), raw: zeroAcc(), graded: zeroAcc(), accessory: zeroAcc(), unassigned: zeroAcc() });

export function addAcc(a: LineAcc, b: LineAcc): LineAcc {
  return {
    grossSalesCents: a.grossSalesCents + b.grossSalesCents,
    discountsCents: a.discountsCents + b.discountsCents,
    refundsCents: a.refundsCents + b.refundsCents,
    cogsCents: a.cogsCents + b.cogsCents,
    paymentFeeCents: a.paymentFeeCents + b.paymentFeeCents,
    shippingResultCents: a.shippingResultCents + b.shippingResultCents,
  };
}
export const totalOf = (s: LineSet): LineAcc => PNL_LINES.reduce((t, l) => addAcc(t, s[l]), zeroAcc());
export function addLineSets(a: LineSet, b: LineSet): LineSet {
  const o = zeroLineSet();
  for (const l of PNL_LINES) o[l] = addAcc(a[l], b[l]);
  return o;
}

/**
 * `PnlColumn` (contrato §3 + §REPORTES-A): todo entero. `fixedCostsCents`/`resultCents` solo viajan en `total`, `own.total` y
 * `previous.total` (§REPORTES-A §6.4: antes `null`, ahora `fixedCostsCents` ≥ 0 y `resultCents = contributionCents − fixedCostsCents`).
 * `netSalesShareBps`/`contributionShareBps` solo viajan en las 5 líneas (§4 «Aditivos en pnl»).
 */
export interface PnlColumn {
  grossSalesCents: number;
  discountsCents: number;
  refundsCents: number;
  netSalesCents: number;
  cogsCents: number;
  grossProfitCents: number;
  marginBps: number | null;
  sellingCosts: { paymentFeeCents: number; shippingResultCents: number };
  contributionCents: number;
  fixedCostsCents?: number;
  resultCents?: number;
  netSalesShareBps?: number | null;
  contributionShareBps?: number | null;
}

/** `fixedCents` presente ⇒ columna de TOTAL (suma `fixedCostsCents` y `resultCents`). */
export function columnOf(a: LineAcc, fixedCents?: number): PnlColumn {
  const netSalesCents = a.grossSalesCents - a.discountsCents - a.refundsCents;
  const grossProfitCents = netSalesCents - a.cogsCents;
  const col: PnlColumn = {
    grossSalesCents: a.grossSalesCents,
    discountsCents: a.discountsCents,
    refundsCents: a.refundsCents,
    netSalesCents,
    cogsCents: a.cogsCents,
    grossProfitCents,
    marginBps: netSalesCents > 0 ? bpsOf(grossProfitCents, netSalesCents) : null,
    sellingCosts: { paymentFeeCents: a.paymentFeeCents, shippingResultCents: a.shippingResultCents },
    contributionCents: grossProfitCents - a.paymentFeeCents + a.shippingResultCents,
  };
  if (fixedCents !== undefined) {
    col.fixedCostsCents = fixedCents;
    col.resultCents = col.contributionCents - fixedCents;
  }
  return col;
}

/** §4: participación de la línea en las ventas netas y en la contribución del total propio; `null` si el total ≤ 0 (pueden ser negativas). */
export function withShares(col: PnlColumn, ownTotal: PnlColumn): PnlColumn {
  col.netSalesShareBps = ownTotal.netSalesCents > 0 ? bpsOf(col.netSalesCents, ownTotal.netSalesCents) : null;
  col.contributionShareBps = ownTotal.contributionCents > 0 ? bpsOf(col.contributionCents, ownTotal.contributionCents) : null;
  return col;
}

/** `Renglón` del contrato (las nueve cifras que se comparan con `Delta`; el total suma además fijos y resultado). */
export const RENGLONES = ['grossSalesCents', 'discountsCents', 'refundsCents', 'netSalesCents', 'cogsCents', 'grossProfitCents', 'paymentFeeCents', 'shippingResultCents', 'contributionCents'] as const;
export type Renglon = (typeof RENGLONES)[number];
export const TOTAL_RENGLONES = [...RENGLONES, 'fixedCostsCents', 'resultCents'] as const;
export type TotalRenglon = (typeof TOTAL_RENGLONES)[number];
export function renglonOf(c: PnlColumn, r: TotalRenglon): number {
  if (r === 'paymentFeeCents') return c.sellingCosts.paymentFeeCents;
  if (r === 'shippingResultCents') return c.sellingCosts.shippingResultCents;
  if (r === 'fixedCostsCents' || r === 'resultCents') return c[r] ?? 0;
  return c[r];
}

/** Contadores visibles en la cifra (regla AUTO): nunca listas. */
export interface LineCounters {
  costMissingCount: number;
  allocationMismatchOrders: number;
}
/** Informativos del `memo` que salen de las mismas lecturas (no suman). */
export interface LineMemo {
  insuranceCents: number;
  adjustmentsCents: number;
  retainedFeeCents: number;
  guideCostCents: number;
}

/** Una partida del pedido: pieza (`OrderItem`) o renglón de accesorio. */
export interface Partida extends Weighted {
  line: Exclude<LineKey, 'unassigned'>;
  /** Peso `cobrado`. */
  weight: number;
  /** Peso del descuento: `unitDiscountCents × cantidad`. */
  discWeight: number;
  /** §REPORTES-TABLERO: identidad de catálogo de la pieza (para la colección). */
  cardId?: string;
  sealedProductId?: string | null;
  /** Solo con `opts.bySet`. Accesorios y «Sin línea»: sin colección. */
  setId?: string | null;
}

export function partidasOf(o: {
  items: readonly { id: string; unitPriceCents: number; unitDiscountCents: number; inventoryItem: { productType: string; cardId?: string; sealedProductId?: string | null } }[];
  accessoryLines: readonly { id: string; quantity: number; unitPriceCents: number; unitDiscountCents: number }[];
}): Partida[] {
  const out: Partida[] = [];
  for (const it of o.items) {
    const inv = it.inventoryItem;
    out.push({ id: it.id, line: inv.productType as Partida['line'], weight: it.unitPriceCents, discWeight: it.unitDiscountCents, cardId: inv.cardId, sealedProductId: inv.sealedProductId });
  }
  for (const l of o.accessoryLines) {
    out.push({ id: l.id, line: 'accessory', weight: l.unitPriceCents * l.quantity, discWeight: l.unitDiscountCents * l.quantity });
  }
  return out;
}

/** Reparte `amount` entre las partidas y lo suma a `field` de la línea de cada una; sin partidas ⇒ todo a `unassigned`. */
function spread(setFor: (setId: string | null | undefined) => LineSet, parts: readonly Partida[], amount: number, field: keyof LineAcc, sign: 1 | -1 = 1): void {
  if (amount === 0) return;
  if (parts.length === 0) {
    setFor(null).unassigned[field] += sign * amount;
    return;
  }
  const alloc = allocateLargestRemainder(amount, parts.map((p) => ({ id: p.id, weight: p.weight })));
  parts.forEach((p, i) => {
    setFor(p.setId)[p.line][field] += sign * alloc[i];
  });
}

/** §REPORTES-TABLERO: colección de una pieza = la de su `SealedProduct` en sellado; si no, la de su carta. */
export async function collectionsOf(
  db: Partial<Pick<PrismaService, 'card' | 'sealedProduct'>>,
  refs: readonly { line: string; cardId?: string; sealedProductId?: string | null }[],
): Promise<(r: { line: string; cardId?: string; sealedProductId?: string | null }) => string | null> {
  const cardIds = [...new Set(refs.map((r) => r.cardId).filter((x): x is string => !!x))];
  const sealedIds = [...new Set(refs.map((r) => (r.line === 'sealed' ? r.sealedProductId : null)).filter((x): x is string => !!x))];
  const cards = new Map<string, string>();
  const sealed = new Map<string, string>();
  for (const ids of chunk(cardIds)) for (const c of await db.card!.findMany({ where: { id: { in: ids } }, select: { id: true, setId: true } })) cards.set(c.id, c.setId);
  for (const ids of chunk(sealedIds)) for (const p of await db.sealedProduct!.findMany({ where: { id: { in: ids } }, select: { id: true, setId: true } })) sealed.set(p.id, p.setId);
  return (r) => (r.line === 'sealed' && r.sealedProductId ? sealed.get(r.sealedProductId) : undefined) ?? (r.cardId ? cards.get(r.cardId) : undefined) ?? null;
}

/** Llave compuesta de un cubo con `bySet`: `<cubo>\u0001<setId|''>`. */
export const BY_SET_SEP = '\u0001';

const PARTS_SELECT = {
  id: true,
  items: { select: { id: true, unitPriceCents: true, unitDiscountCents: true, inventoryItem: { select: { productType: true, cardId: true, sealedProductId: true } } } },
  accessoryLines: { select: { id: true, quantity: true, unitPriceCents: true, unitDiscountCents: true } },
} satisfies Prisma.OrderSelect;

const chunk = <T,>(xs: T[], n = 5000): T[][] => {
  const o: T[][] = [];
  for (let i = 0; i < xs.length; i += n) o.push(xs.slice(i, i + n));
  return o;
};

/**
 * El P&L por línea por cubos. `keyOf(fecha)` decide el cubo de cada componente con la MISMA tabla de fechas de `pnlBuckets`.
 * Un cubo sin movimientos NO aparece en el mapa. `counters`/`memo`/`estimate` son opcionales y se acumulan (todo el rango).
 */
export async function pnlLinesBuckets(
  db: LinesDb,
  range: Prisma.DateTimeFilter | undefined,
  keyOf: (d: Date | null) => string,
  opts: {
    estimate?: { orders: number; cents: number };
    counters?: LineCounters;
    memo?: LineMemo;
    /** §REPORTES-TABLERO: la llave del mapa es `<cubo>\u0001<setId>` (misma regla de dinero, solo se separa por colección). */
    bySet?: boolean;
    /** Limita `estimate` a los instantes que lo cumplen. */
    estimateIn?: (d: Date | null) => boolean;
  } = {},
): Promise<Map<string, LineSet>> {
  const out = new Map<string, LineSet>();
  const countedStripeCostOf = makeStripeCostOf(db, opts.estimate);
  const plainStripeCostOf = opts.estimateIn ? makeStripeCostOf(db) : countedStripeCostOf;
  const stripeCostOf = (r: Parameters<typeof countedStripeCostOf>[0], d: Date | null) => (!opts.estimateIn || opts.estimateIn(d) ? countedStripeCostOf : plainStripeCostOf)(r);
  const at = (d: Date | null | undefined, setId?: string | null): LineSet => {
    const k = opts.bySet ? `${keyOf(d ?? null)}${BY_SET_SEP}${setId ?? ''}` : keyOf(d ?? null);
    let b = out.get(k);
    if (!b) {
      b = zeroLineSet();
      out.set(k, b);
    }
    return b;
  };
  const partsCache = new Map<string, Partida[]>();

  // 1) Pedidos liquidados del rango (mismo predicado que `pnlBuckets`). Aquí SÍ se leen los renglones de accesorio de TODO
  //    `status` (pesos), y el costo solo cuenta los `sold` (como `pnlBuckets`).
  const settledOrders = await db.order.findMany({
    where: { status: { in: ['settled', 'refunded'] }, settledAt: range ?? { not: null } },
    include: {
      // Solo las columnas que se usan (RT-S1: `include` entero multiplicaba la memoria del barrido).
      items: {
        select: {
          id: true,
          unitPriceCents: true,
          unitDiscountCents: true,
          inventoryItem: { select: { productType: true, cardId: true, sealedProductId: true, acquisitionCostCents: true, acquisitionCostIvaCents: true } },
        },
      },
      accessoryLines: {
        select: {
          id: true,
          kind: true,
          status: true,
          quantity: true,
          unitPriceCents: true,
          unitDiscountCents: true,
          unitCostCents: true,
          shipmentLine: { select: { missingQty: true } },
          components: { select: { quantity: true, unitCostCents: true } },
        },
      },
    },
  });
  // 2) Lecturas del resto (mismos predicados que `pnlBuckets`).
  const [shipments, adjustments, refundRows, buylist] = await Promise.all([
    db.shipmentRequest.findMany({
      where: { ...OUTBOUND_ONLY, status: { in: ['picking', 'guia', 'enviado', 'entregado'] }, ...(range ? { pickingAt: range } : {}) },
    }),
    db.shipmentCostAdjustment.findMany({
      where: range ? { chargedAt: range } : {},
      select: { amountCents: true, ivaCents: true, chargedAt: true, shipmentRequest: { select: { orderId: true } } },
    }),
    refundRowsInPeriod(db, range),
    buylistRowsInPeriod(db, range),
  ]);

  // 3) A qué pedido/partida se atribuye lo que no es un pedido liquidado del rango.
  for (const o of settledOrders) partsCache.set(o.id, partidasOf(o));
  const itemIds = [...new Set(refundRows.map((r) => r.orderItemId).filter((x): x is string => !!x))];
  const refundShipIds = [...new Set(refundRows.map((r) => r.shipmentRequestId).filter((x): x is string => !!x))];
  const itemInfo = new Map<string, { line: Partida['line']; cardId?: string; sealedProductId?: string | null; setId?: string | null }>();
  for (const ids of chunk(itemIds)) {
    for (const it of await db.orderItem.findMany({ where: { id: { in: ids } }, select: { id: true, inventoryItem: { select: { productType: true, cardId: true, sealedProductId: true } } } })) {
      itemInfo.set(it.id, { line: it.inventoryItem.productType as Partida['line'], cardId: it.inventoryItem.cardId, sealedProductId: it.inventoryItem.sealedProductId });
    }
  }
  const shipOrder = new Map<string, string | null>();
  for (const ids of chunk(refundShipIds)) {
    for (const s of await db.shipmentRequest.findMany({ where: { id: { in: ids } }, select: { id: true, orderId: true } })) shipOrder.set(s.id, s.orderId);
  }
  const wanted = new Set<string>();
  for (const s of shipments) if (s.orderId) wanted.add(s.orderId);
  for (const a of adjustments) if (a.shipmentRequest.orderId) wanted.add(a.shipmentRequest.orderId);
  for (const r of refundRows) {
    if (r.orderId) wanted.add(r.orderId);
    const so = r.shipmentRequestId ? shipOrder.get(r.shipmentRequestId) : null;
    if (so) wanted.add(so);
  }
  for (const ids of chunk([...wanted].filter((id) => !partsCache.has(id)))) {
    for (const o of await db.order.findMany({ where: { id: { in: ids } }, select: PARTS_SELECT })) partsCache.set(o.id, partidasOf(o));
  }
  const partsOf = (orderId: string | null | undefined): Partida[] => (orderId ? (partsCache.get(orderId) ?? []) : []);
  if (opts.bySet) {
    const refs = [...[...partsCache.values()].flat(), ...itemInfo.values()];
    const setOf = await collectionsOf(db, refs);
    for (const r of refs) if (r.line !== 'accessory') r.setId = setOf(r);
  }

  // 4) Pedidos liquidados.
  for (const o of settledOrders) {
    const setFor = (setId: string | null | undefined) => at(o.settledAt, setId);
    const parts = partsCache.get(o.id)!;
    if (opts.counters && parts.reduce((s, p) => s + p.weight, 0) !== o.subtotalCents) opts.counters.allocationMismatchOrders += 1;
    // Ingreso sin IVA y descuento sin IVA (bruto − descuento = neto, exacto).
    const net = netRevenueCents(o);
    const discountNet = ivaIsIncluded(o.priceConvention)
      ? taxBaseCentsOf(o.subtotalCents + o.discountCents, o.ivaRatePct) - taxBaseCentsOf(o.subtotalCents, o.ivaRatePct)
      : o.discountCents;
    if (parts.length === 0) {
      setFor(null).unassigned.grossSalesCents += net + discountNet;
      setFor(null).unassigned.discountsCents += discountNet;
    } else {
      const netA = allocateLargestRemainder(net, parts);
      const useDisc = parts.some((p) => p.discWeight > 0);
      const discA = allocateLargestRemainder(
        discountNet,
        parts.map((p) => ({ id: p.id, weight: useDisc ? p.discWeight : p.weight })),
      );
      parts.forEach((p, i) => {
        setFor(p.setId)[p.line].grossSalesCents += netA[i] + discA[i];
        setFor(p.setId)[p.line].discountsCents += discA[i];
      });
    }
    spread(setFor, parts, await stripeCostOf(o, o.settledAt), 'paymentFeeCents');
    if (o.fulfillmentMode === 'direct_ship') spread(setFor, parts, netShippingRevenueCents(o), 'shippingResultCents');
    // Costo de lo vendido: directo a la línea de su partida (mismo neto de IVA que `pnlBuckets`).
    for (const it of o.items) {
      if (it.inventoryItem.acquisitionCostCents == null && opts.counters) opts.counters.costMissingCount += 1;
      setFor(parts.find((p) => p.id === it.id)?.setId)[it.inventoryItem.productType].cogsCents += (it.inventoryItem.acquisitionCostCents ?? 0) - (it.inventoryItem.acquisitionCostIvaCents ?? 0);
    }
    setFor(null).accessory.cogsCents += accessoryCogsCents(o.accessoryLines.filter((l) => l.status === 'sold'));
  }

  // 5) Envíos (retiros de bóveda y fulfillment): con `orderId` ⇒ por `cobrado` de ese pedido; sin pedido ⇒ `unassigned`.
  for (const s of shipments) {
    const setFor = (setId: string | null | undefined) => at(s.pickingAt, setId);
    const parts = partsOf(s.orderId);
    spread(setFor, parts, shipmentNetRevenueCents(s), 'shippingResultCents');
    spread(setFor, parts, netShippingCostCents(s), 'shippingResultCents', -1);
    spread(setFor, parts, await stripeCostOf(s, s.pickingAt), 'paymentFeeCents');
    if (opts.memo) opts.memo.insuranceCents += s.insuranceCostCents ?? 0;
  }
  for (const a of adjustments) {
    const net = a.amountCents - a.ivaCents;
    spread((setId) => at(a.chargedAt, setId), partsOf(a.shipmentRequest.orderId), net, 'shippingResultCents', -1);
    if (opts.memo) opts.memo.adjustmentsCents += net;
  }

  // 6) Reembolsos: la mercancía (+ comisión devuelta + compensación) a `refundsCents`; el envío neto resta de `shippingResultCents`.
  for (const r of refundRows) {
    const setFor = (setId: string | null | undefined) => at(r.at, setId);
    const merch = r.merchNetCents + r.processingFeeCents + r.compensationCents;
    const itemLine = r.orderItemId ? itemInfo.get(r.orderItemId) : undefined;
    if (itemLine) {
      setFor(itemLine.setId)[itemLine.line].refundsCents += merch;
      setFor(itemLine.setId)[itemLine.line].shippingResultCents -= r.shippingNetCents;
    } else if (r.orderAccessoryLineId) {
      setFor(null).accessory.refundsCents += merch;
      setFor(null).accessory.shippingResultCents -= r.shippingNetCents;
    } else {
      const orderId = r.orderId ?? (r.shipmentRequestId ? shipOrder.get(r.shipmentRequestId) : null) ?? null;
      const parts = partsOf(orderId);
      spread(setFor, parts, merch, 'refundsCents');
      spread(setFor, parts, r.shippingNetCents, 'shippingResultCents', -1);
    }
  }

  // 7) Buylist: todo `unassigned` (tarifa retenida +, guía de entrada −).
  for (const g of buylist.skydropxGuides) {
    const c = skydropxInboundGuideCostCents(g);
    at(g.labelPurchasedAt).unassigned.shippingResultCents -= c;
    if (opts.memo) opts.memo.guideCostCents += c;
  }
  for (const sr of buylist.manualGuides) {
    if (isSkydropxInbound(sr.inboundShipment)) continue;
    const c = sr.guideActualCostCents ?? 0;
    at(sr.guideSentAt ?? sr.shipmentConfirmedAt).unassigned.shippingResultCents -= c;
    if (opts.memo) opts.memo.guideCostCents += c;
  }
  for (const sr of buylist.paid) {
    const retained = retainedShippingFeeCents(sr);
    at(sr.paidAt).unassigned.shippingResultCents += retained;
    if (opts.memo) opts.memo.retainedFeeCents += retained;
  }
  return out;
}

