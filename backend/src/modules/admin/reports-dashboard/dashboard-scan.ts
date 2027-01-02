/**
 * dashboard-scan.ts — §REPORTES-TABLERO §7: cada lectura barre UNA vez el tramo completo y agrega en memoria (ninguna consulta
 * por cubo, mes ni colección). ⛔ Sin fórmulas de dinero nuevas: el P&L sale de `pnlLinesBuckets`; los repartos, de
 * `allocateLargestRemainder`; el ingreso, de `netRevenueCents`.
 */
import { OrderStatus } from '@prisma/client';
import type { PrismaService } from '../../../prisma/prisma.service';
import { toMexicoCityDateKey } from '../../../common/business-days';
import { netRevenueCents } from '../../../common/money';
import { pieceDisplayIdentityOf } from '../../../common/piece-display-identity';
import { customerKeyOf } from '../../sales-analytics/sales-analytics.service';
import { isoWeekday, mxHour, mxRange, type Ymd } from '../../sales-analytics/sales-period';
import { allocateLargestRemainder, LineKey, PNL_LINES } from '../pnl-allocation';
import { addAcc, BY_SET_SEP, collectionsOf, LineAcc, LineCounters, pnlLinesBuckets, zeroAcc } from '../pnl-lines';
import type { Range } from './dashboard-period';
import type { DashLine, DashLineFilter } from './dashboard.types';

export interface Selection {
  line: DashLineFilter;
  setId: string | null;
}
export const ALL: Selection = { line: 'all', setId: null };
export const matches = (s: Selection, r: { line: LineKey; setId: string | null }) =>
  (s.line === 'all' || r.line === s.line) && (s.setId === null || r.setId === s.setId);
export const within = (day: Ymd, r: Range) => day >= r.from && day <= r.to;

// ── P&L por día · línea · colección ──

export interface PnlCell {
  day: Ymd;
  setId: string | null;
  line: LineKey;
  acc: LineAcc;
}
const isZero = (a: LineAcc) => !a.grossSalesCents && !a.discountsCents && !a.refundsCents && !a.cogsCents && !a.paymentFeeCents && !a.shippingResultCents;

export async function readPnlCells(
  db: Parameters<typeof pnlLinesBuckets>[0],
  range: Range,
  opts: { estimate?: { orders: number; cents: number }; counters?: LineCounters; estimateIn?: (d: Date | null) => boolean } = {},
): Promise<PnlCell[]> {
  const map = await pnlLinesBuckets(db, mxRange(range.from, range.to), (d) => (d ? toMexicoCityDateKey(d) : ''), { ...opts, bySet: true });
  const out: PnlCell[] = [];
  for (const [key, set] of map) {
    const [day, setId] = key.split(BY_SET_SEP);
    for (const line of PNL_LINES) if (!isZero(set[line])) out.push({ day, setId: setId || null, line, acc: set[line] });
  }
  return out;
}

export function sumCells(cells: readonly PnlCell[], r: Range, sel: Selection): LineAcc {
  let acc = zeroAcc();
  for (const c of cells) if (within(c.day, r) && matches(sel, c)) acc = addAcc(acc, c.acc);
  return acc;
}

// ── Pedidos cobrados (pedidos, ticket, piezas, productos, horas, clientes) ──

export interface OrderPart {
  line: Exclude<DashLine, 'unassigned'>;
  setId: string | null;
  setName: string | null;
  productKey: string;
  name: string;
  pieces: number;
  /** Parte de lo cobrado al cliente (Σ = `totalCents`). */
  chargedCents: number;
  /** Parte del ingreso sin IVA (Σ = `netRevenueCents`). */
  netCents: number;
}
export interface OrderFact {
  id: string;
  day: Ymd;
  settledAt: Date;
  weekday: number;
  block: number;
  customer: string;
  totalCents: number;
  /** `refunded` no entra a «productos» (como `reports/sales.top`). */
  refunded: boolean;
  costMissing: number;
  mismatch: boolean;
  settledOrRefunded: boolean;
  parts: OrderPart[];
}

const SOLD: OrderStatus[] = ['settled', 'refunded', 'chargeback'];

export async function readOrders(db: Pick<PrismaService, 'order'>, range: Range): Promise<OrderFact[]> {
  const rows = await db.order.findMany({
    where: { status: { in: SOLD }, settledAt: mxRange(range.from, range.to) },
    select: {
      id: true,
      settledAt: true,
      status: true,
      totalCents: true,
      subtotalCents: true,
      ivaRatePct: true,
      priceConvention: true,
      userId: true,
      guestEmail: true,
      user: { select: { email: true } },
      items: {
        select: {
          id: true,
          unitPriceCents: true,
          finish: true,
          inventoryItem: {
            select: {
              productType: true,
              finish: true,
              cardId: true,
              sealedProductId: true,
              sealedProductName: true,
              acquisitionCostCents: true,
              card: { select: { name: true, number: true, setId: true, set: { select: { name: true } } } },
              sealedProduct: { select: { name: true, setId: true, set: { select: { name: true } } } },
            },
          },
        },
      },
      accessoryLines: { select: { id: true, kind: true, quantity: true, unitPriceCents: true, accessoryId: true, deckName: true, snapshot: true } },
    },
  });
  return rows.map((o) => {
    const settledAt = o.settledAt as Date;
    const raw: (Omit<OrderPart, 'chargedCents' | 'netCents'> & { id: string; weight: number })[] = [];
    let costMissing = 0;
    for (const it of o.items) {
      const inv = it.inventoryItem;
      if (inv.acquisitionCostCents == null) costMissing += 1;
      const sp = inv.productType === 'sealed' ? inv.sealedProduct : null;
      const finish = it.finish ?? inv.finish;
      const name = inv.productType === 'sealed' ? pieceDisplayIdentityOf(inv).name : inv.card.name;
      raw.push({
        id: it.id,
        weight: it.unitPriceCents,
        line: inv.productType,
        setId: sp ? sp.setId : inv.card.setId,
        setName: sp ? sp.set.name : inv.card.set.name,
        productKey: inv.productType === 'sealed' ? `sealed:${inv.sealedProductId ?? name}` : `card:${inv.cardId}|${inv.productType}|${finish}`,
        name,
        pieces: 1,
      });
    }
    for (const l of o.accessoryLines) {
      const snapName = (l.snapshot as { name?: unknown } | null)?.name;
      const name = typeof snapName === 'string' ? snapName : (l.deckName ?? 'Accesorio');
      raw.push({
        id: l.id,
        weight: l.unitPriceCents * l.quantity,
        line: 'accessory',
        setId: null,
        setName: null,
        productKey: `acc:${l.accessoryId ?? name}`,
        name,
        pieces: l.kind === 'energy_bundle' ? 1 : l.quantity,
      });
    }
    const charged = allocateLargestRemainder(o.totalCents, raw);
    const net = allocateLargestRemainder(netRevenueCents(o), raw);
    return {
      id: o.id,
      day: toMexicoCityDateKey(settledAt),
      settledAt,
      weekday: isoWeekday(toMexicoCityDateKey(settledAt)),
      block: Math.floor(mxHour(settledAt) / 3),
      customer: customerKeyOf({ userId: o.userId, userEmail: o.user?.email ?? null, guestEmail: o.guestEmail }),
      totalCents: o.totalCents,
      refunded: o.status === 'refunded',
      settledOrRefunded: o.status !== 'chargeback',
      costMissing,
      mismatch: raw.reduce((s, p) => s + p.weight, 0) !== o.subtotalCents,
      parts: raw.map(({ id: _id, weight: _w, ...p }, i) => ({ ...p, chargedCents: charged[i], netCents: net[i] })),
    };
  });
}

export interface SelectedOrder {
  order: OrderFact;
  parts: OrderPart[];
  chargedCents: number;
  pieces: number;
}

/** Los pedidos con ≥ 1 partida de la selección, con lo cobrado y las piezas de esa parte. Sin filtro: el pedido entero. */
export function selectOrders(orders: readonly OrderFact[], r: Range, sel: Selection): SelectedOrder[] {
  const out: SelectedOrder[] = [];
  const unfiltered = sel.line === 'all' && sel.setId === null;
  for (const o of orders) {
    if (!within(o.day, r)) continue;
    const parts = unfiltered ? o.parts : o.parts.filter((p) => matches(sel, p));
    if (!unfiltered && parts.length === 0) continue;
    out.push({
      order: o,
      parts,
      chargedCents: unfiltered ? o.totalCents : parts.reduce((s, p) => s + p.chargedCents, 0),
      pieces: parts.reduce((s, p) => s + p.pieces, 0),
    });
  }
  return out;
}

// ── Pagado a vendedores (compras) ──

export interface PurchaseCell {
  day: Ymd;
  line: LineKey;
  setId: string | null;
  paidCents: number;
  creditCents: number;
  /** Piezas de inventario nacidas de esas solicitudes. */
  pieces: number;
}

/**
 * Solicitudes `pagada` por `paidAt`. Efectivo y crédito se reparten por mayor residuo entre las cartas compradas (no
 * rechazadas), peso `approvedPriceCents ?? quotedPriceCents`; sin cartas ⇒ «Sin línea».
 */
export async function readPurchases(db: Pick<PrismaService, 'sellRequest' | 'inventoryItem' | 'card' | 'sealedProduct'>, range: Range): Promise<PurchaseCell[]> {
  const reqs = await db.sellRequest.findMany({
    where: { status: 'pagada', paidAt: mxRange(range.from, range.to) },
    select: {
      paidAt: true,
      payoutNetCents: true,
      payoutCreditNetCents: true,
      items: { select: { id: true, itemStatus: true, productType: true, approvedPriceCents: true, quotedPriceCents: true, card: { select: { setId: true } } } },
    },
  });
  const out: PurchaseCell[] = [];
  const dayOfItem = new Map<string, Ymd>();
  for (const r of reqs) {
    const day = toMexicoCityDateKey(r.paidAt as Date);
    const cash = r.payoutNetCents ?? 0;
    const credit = r.payoutCreditNetCents ?? 0;
    for (const it of r.items) dayOfItem.set(it.id, day);
    const bought = r.items.filter((it) => it.itemStatus !== 'rechazada');
    if (bought.length === 0) {
      out.push({ day, line: 'unassigned', setId: null, paidCents: cash, creditCents: credit, pieces: 0 });
      continue;
    }
    const w = bought.map((it) => ({ id: it.id, weight: it.approvedPriceCents ?? it.quotedPriceCents ?? 0 }));
    const a = allocateLargestRemainder(cash, w);
    const b = allocateLargestRemainder(credit, w);
    bought.forEach((it, i) => out.push({ day, line: it.productType, setId: it.card.setId, paidCents: a[i], creditCents: b[i], pieces: 0 }));
  }
  const ids = [...dayOfItem.keys()];
  const pieces: { sourceSellRequestItemId: string | null; productType: LineKey; cardId: string; sealedProductId: string | null }[] = [];
  for (let i = 0; i < ids.length; i += 5000) {
    pieces.push(
      ...(await db.inventoryItem.findMany({
        where: { sourceSellRequestItemId: { in: ids.slice(i, i + 5000) } },
        select: { sourceSellRequestItemId: true, productType: true, cardId: true, sealedProductId: true },
      })),
    );
  }
  const refs = pieces.map((p) => ({ line: p.productType, cardId: p.cardId, sealedProductId: p.sealedProductId }));
  const setOf = await collectionsOf(db, refs);
  pieces.forEach((p, i) => out.push({ day: dayOfItem.get(p.sourceSellRequestItemId as string)!, line: p.productType, setId: setOf(refs[i]), paidCents: 0, creditCents: 0, pieces: 1 }));
  return out;
}

export function sumPurchases(cells: readonly PurchaseCell[], r: Range, sel: Selection): { paidCents: number; creditCents: number; pieces: number } {
  const t = { paidCents: 0, creditCents: 0, pieces: 0 };
  for (const c of cells) {
    if (!within(c.day, r) || !matches(sel, c)) continue;
    t.paidCents += c.paidCents;
    t.creditCents += c.creditCents;
    t.pieces += c.pieces;
  }
  return t;
}
