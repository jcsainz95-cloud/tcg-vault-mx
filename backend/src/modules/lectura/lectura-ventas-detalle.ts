/**
 * lectura-ventas-detalle.ts — 🔒💰 §LECTURA-2 lote B (API_CONTRACT_LECTURA_2B §1-§6): la parte PURA de `ventas_detalle`. Grano
 * (día de México × artículo idéntico), reparto, reembolsos, margen, filtros, orden, cursor, totales y cuadre. ⛔ Las reglas de
 * dinero son las que ya existen: `netRevenueCents`, `allocateByWeight` (mezcla de `ventas`), `allocateLargestRemainder` y
 * `partidasOf` (P&L por línea), `accessoryCogsCents` (P&L). ⛔ Cero datos personales: ni pedido, folio, hora, cliente, destino,
 * descuento ni ids de pieza o renglón salen de aquí. Dinero en centavos MXN enteros sin IVA; `null` = no se sabe.
 */
import { createHmac, timingSafeEqual } from 'crypto';
import type { OrderStatus, PriceConvention } from '@prisma/client';
import { BusinessException } from '../../common/business.exception';
import { tcgFold } from '../../common/card-fuzzy';
import { parseEnumFilter } from '../../common/enum-filter';
import { toMexicoCityDateKey } from '../../common/business-days';
import { netRevenueCents } from '../../common/money';
import { accessoryCogsCents, type RefundRow } from '../admin/pnl-core';
import { allocateLargestRemainder } from '../admin/pnl-allocation';
import type { Partida } from '../admin/pnl-lines';
import { allocateByWeight } from '../sales-analytics/sales-figures';
import { resolvePeriod, type Ymd } from '../sales-analytics/sales-period';
import {
  articleIdentityOf,
  bad,
  blank,
  groupKeyOf,
  hasKnownCost,
  intParam,
  INVENTARIO_CURSOR_MAX,
  INVENTARIO_SIN_COSTO,
  INVENTARIO_TIPOS,
  LightPiece,
  matchesTipoTexto,
  parseTexto,
  sha,
} from './lectura-inventario';

export const VENTAS_DETALLE_ORDENES = ['dia', 'venta', 'piezas', 'margen'] as const;
export type VentasDetalleOrden = (typeof VENTAS_DETALLE_ORDENES)[number];
export const VENTAS_DETALLE_LIMIT_DEFAULT = 50;
export const VENTAS_DETALLE_LIMIT_MAX = 100;

// ── Entrada (§2) ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface VentasDetalleRawQuery {
  preset?: string;
  from?: string;
  to?: string;
  tipo?: string;
  texto?: string;
  sinCosto?: string;
  orden?: string;
  limit?: string;
  cursor?: string;
}

export interface VentasDetalleQuery {
  from: Ymd;
  to: Ymd;
  tipo: (typeof INVENTARIO_TIPOS)[number];
  texto: string | null;
  sinCosto: boolean;
  orden: VentasDetalleOrden;
  limit: number;
  cursor: string | null;
}

/** UN solo punto de validación para REST y MCP. El periodo es el de `ventas` (`resolvePeriod`: def. 7 días, máx. 366). */
export function parseVentasDetalleQuery(q: VentasDetalleRawQuery, now: Date): VentasDetalleQuery {
  const tipo = parseEnumFilter('tipo', q.tipo, INVENTARIO_TIPOS) ?? 'todo';
  const orden = parseEnumFilter('orden', q.orden, VENTAS_DETALLE_ORDENES) ?? 'dia';
  const texto = parseTexto(q.texto);
  const sinCosto = parseEnumFilter('sinCosto', q.sinCosto, INVENTARIO_SIN_COSTO) === 'true';
  const period = resolvePeriod({ preset: q.preset, from: q.from, to: q.to }, now);
  let cursor: string | null = null;
  if (!blank(q.cursor)) {
    if (typeof q.cursor !== 'string' || q.cursor.length > INVENTARIO_CURSOR_MAX) throw bad('cursor', 'invalid cursor');
    cursor = q.cursor;
  }
  return {
    from: period.from,
    to: period.to,
    tipo,
    texto,
    sinCosto,
    orden,
    limit: intParam('limit', q.limit, 1, VENTAS_DETALLE_LIMIT_MAX) ?? VENTAS_DETALLE_LIMIT_DEFAULT,
    cursor,
  };
}

// ── Lo leído (la forma que entrega el servicio) ──────────────────────────────────────────────────────────────────────────────

export interface SoldOrder {
  id: string;
  settledAt: Date;
  status: OrderStatus;
  subtotalCents: number;
  ivaRatePct: number;
  priceConvention: PriceConvention;
  accessoryLines: {
    id: string;
    kind: string;
    status: string;
    quantity: number;
    unitPriceCents: number;
    unitCostCents: number | null;
    shipmentLine: { missingQty: number } | null;
    components: { quantity: number; unitCostCents: number | null }[];
  }[];
  items: { id: string; unitPriceCents: number; piece: LightPiece }[];
}

/** A qué se le atribuye un reembolso (`pnl-lines.ts`, «Reembolsos»): a una pieza, a las partidas de un pedido, o a nada. */
export type RefundTarget = { piece: LightPiece } | { parts: readonly (Partida & { piece: LightPiece | null })[] } | null;
export interface AttributedRefund {
  row: Pick<RefundRow, 'at' | 'merchNetCents' | 'shippingNetCents'>;
  target: RefundTarget;
}

// ── Grano, reparto y reembolsos (§1, §3, §4) ─────────────────────────────────────────────────────────────────────────────────

interface Cell {
  dia: Ymd;
  key: string;
  piezas: number;
  ventaNetaCents: number;
  costoCents: number;
  piezasSinCosto: number;
  ventaNetaSinCostoCents: number;
  reembolsoCents: number;
  reembolsoSinCostoCents: number;
}

export interface Periodo {
  ventaNetaCents: number;
  ventaNetaFueraDeFilasCents: number;
  ventaNetaContracargoCents: number;
  costoNetoCents: number;
  reembolsoMercanciaCents: number;
  reembolsoFueraDeFilasCents: number;
  reembolsoEnvioCents: number;
}

export interface ArticleDay extends ReturnType<typeof articleIdentityOf> {
  dia: Ymd;
  /** Huella del artículo: desempate del orden y del cursor (no revela ids) y llave de «quedan». */
  keyHash: string;
  piezas: number;
  ventaNetaCents: number;
  costoNetoCents: number | null;
  piezasSinCosto: number;
  ventaNetaSinCostoCents: number;
  margenCents: number | null;
  reembolsoCents: number;
  /** La parte de `reembolsoCents` de piezas sin costo: su venta nunca entró al margen. */
  reembolsoSinCostoCents: number;
  margenTrasReembolsoCents: number | null;
}

/**
 * «Ninguna pieza con costo» ⇒ `null`; sin piezas vendidas (solo reembolso) ⇒ `0`, que es un hecho. Del margen solo se resta lo
 * devuelto de piezas CON costo; «tras reembolso» es `null` solo si no hay margen ni nada que restar (así Σ filas = `totales`).
 */
function moneyOf(c: Omit<Cell, 'dia' | 'key'>) {
  const unknown = c.piezas > 0 && c.piezasSinCosto === c.piezas;
  const costoNetoCents = unknown ? null : c.costoCents;
  const margenCents = unknown ? null : c.ventaNetaCents - c.ventaNetaSinCostoCents - c.costoCents;
  const resta = c.reembolsoCents - c.reembolsoSinCostoCents;
  return { costoNetoCents, margenCents, margenTrasReembolsoCents: margenCents == null && resta === 0 ? null : (margenCents ?? 0) - resta };
}

/** El reparto de la venta neta de un pedido (§3): mismos ids que `mix.byProductType`, accesorios incluidos, por lo cobrado. */
export function saleSharesOf(o: SoldOrder): { net: number; share: Map<string, number> } {
  const net = netRevenueCents(o);
  const share = allocateByWeight(net, [
    ...o.items.map((it) => ({ id: it.id, w: it.unitPriceCents })),
    ...o.accessoryLines.map((l) => ({ id: `acc:${l.id}`, w: l.unitPriceCents * l.quantity })),
  ]);
  return { net, share };
}

/** Filas (día × artículo) y el cuadre del periodo, sin filtros. */
export function buildVentasDetalle(orders: readonly SoldOrder[], refunds: readonly AttributedRefund[]): { rows: ArticleDay[]; periodo: Periodo } {
  const cells = new Map<string, Cell>();
  // Representante de cada artículo (de él salen nombre y atributos): su pieza más vieja entre las que aparecen.
  const reps = new Map<string, LightPiece>();
  const cellOf = (dia: Ymd, piece: LightPiece): Cell => {
    const key = groupKeyOf(piece);
    const rep = reps.get(key);
    if (!rep || piece.createdAt < rep.createdAt || (piece.createdAt.getTime() === rep.createdAt.getTime() && piece.id < rep.id)) reps.set(key, piece);
    const id = `${dia}${key}`;
    let cell = cells.get(id);
    if (!cell) {
      cell = { dia, key, piezas: 0, ventaNetaCents: 0, costoCents: 0, piezasSinCosto: 0, ventaNetaSinCostoCents: 0, reembolsoCents: 0, reembolsoSinCostoCents: 0 };
      cells.set(id, cell);
    }
    return cell;
  };
  const periodo: Periodo = {
    ventaNetaCents: 0,
    ventaNetaFueraDeFilasCents: 0,
    ventaNetaContracargoCents: 0,
    costoNetoCents: 0,
    reembolsoMercanciaCents: 0,
    reembolsoFueraDeFilasCents: 0,
    reembolsoEnvioCents: 0,
  };

  for (const o of orders) {
    const dia = toMexicoCityDateKey(o.settledAt);
    const { net, share } = saleSharesOf(o);
    periodo.ventaNetaCents += net;
    if (o.status === 'chargeback') periodo.ventaNetaContracargoCents += net;
    if (share.size === 0) periodo.ventaNetaFueraDeFilasCents += net;
    for (const l of o.accessoryLines) periodo.ventaNetaFueraDeFilasCents += share.get(`acc:${l.id}`)!;
    for (const it of o.items) {
      const cell = cellOf(dia, it.piece);
      const sale = share.get(it.id)!;
      cell.piezas += 1;
      cell.ventaNetaCents += sale;
      if (hasKnownCost(it.piece)) cell.costoCents += it.piece.acquisitionCostCents! - it.piece.acquisitionCostIvaCents;
      else {
        cell.piezasSinCosto += 1;
        cell.ventaNetaSinCostoCents += sale;
      }
    }
    // El costo del periodo es el de `finanzas` (`pnlBuckets`): sin contracargos, con accesorios `sold`.
    if (o.status !== 'chargeback') {
      for (const it of o.items) periodo.costoNetoCents += (it.piece.acquisitionCostCents ?? 0) - (it.piece.acquisitionCostIvaCents ?? 0);
      periodo.costoNetoCents += accessoryCogsCents(o.accessoryLines.filter((l) => l.status === 'sold'));
    }
  }

  // Reembolsos: restan en SU día, solo la mercancía neta.
  for (const { row, target } of refunds) {
    periodo.reembolsoMercanciaCents += row.merchNetCents;
    periodo.reembolsoEnvioCents += row.shippingNetCents;
    if (row.merchNetCents === 0) continue;
    const dia = toMexicoCityDateKey(row.at!);
    const toCell = (piece: LightPiece | null, cents: number) => {
      if (cents === 0) return;
      if (!piece) {
        periodo.reembolsoFueraDeFilasCents += cents;
        return;
      }
      const cell = cellOf(dia, piece);
      cell.reembolsoCents += cents;
      if (!hasKnownCost(piece)) cell.reembolsoSinCostoCents += cents;
    };
    if (target == null) toCell(null, row.merchNetCents);
    else if ('piece' in target) toCell(target.piece, row.merchNetCents);
    else if (target.parts.length === 0) toCell(null, row.merchNetCents);
    else allocateLargestRemainder(row.merchNetCents, target.parts).forEach((cents, i) => toCell(target.parts[i].piece, cents));
  }

  const identities = new Map([...reps].map(([key, rep]) => [key, { ...articleIdentityOf(rep), keyHash: sha(key) }]));
  const rows = [...cells.values()].map((c): ArticleDay => {
    const m = moneyOf(c);
    return {
      ...identities.get(c.key)!,
      dia: c.dia,
      piezas: c.piezas,
      ventaNetaCents: c.ventaNetaCents,
      costoNetoCents: m.costoNetoCents,
      piezasSinCosto: c.piezasSinCosto,
      ventaNetaSinCostoCents: c.ventaNetaSinCostoCents,
      margenCents: m.margenCents,
      reembolsoCents: c.reembolsoCents,
      reembolsoSinCostoCents: c.reembolsoSinCostoCents,
      margenTrasReembolsoCents: m.margenTrasReembolsoCents,
    };
  });
  return { rows, periodo };
}

export function filterRows(rows: readonly ArticleDay[], q: VentasDetalleQuery): ArticleDay[] {
  const needle = q.texto == null ? null : tcgFold(q.texto);
  return rows.filter((r) => matchesTipoTexto(r, q.tipo, needle) && !(q.sinCosto && r.piezasSinCosto < 1));
}

/** §3 `totales`: todo lo filtrado, con las mismas reglas de `null` que una fila. */
export function totalsOfRows(rows: readonly ArticleDay[]) {
  const sum = (f: (r: ArticleDay) => number) => rows.reduce((a, r) => a + f(r), 0);
  const c = {
    piezas: sum((r) => r.piezas),
    ventaNetaCents: sum((r) => r.ventaNetaCents),
    costoCents: sum((r) => r.costoNetoCents ?? 0),
    piezasSinCosto: sum((r) => r.piezasSinCosto),
    ventaNetaSinCostoCents: sum((r) => r.ventaNetaSinCostoCents),
    reembolsoCents: sum((r) => r.reembolsoCents),
    reembolsoSinCostoCents: sum((r) => r.reembolsoSinCostoCents),
  };
  const m = moneyOf(c);
  return {
    piezas: c.piezas,
    ventaNetaCents: c.ventaNetaCents,
    costoNetoCents: m.costoNetoCents,
    ventaNetaSinCostoCents: c.ventaNetaSinCostoCents,
    piezasSinCosto: c.piezasSinCosto,
    margenCents: m.margenCents,
    reembolsoCents: c.reembolsoCents,
    reembolsoSinCostoCents: c.reembolsoSinCostoCents,
    margenTrasReembolsoCents: m.margenTrasReembolsoCents,
  };
}

// ── Orden y cursor por llave (§2) ────────────────────────────────────────────────────────────────────────────────────────────

export interface DetailPos {
  /** Valor principal del orden (`null` en `dia`, o margen desconocido). */
  v: number | null;
  d: Ymd;
  k: string;
}

export function detailPosOf(r: ArticleDay, orden: VentasDetalleOrden): DetailPos {
  const v = orden === 'venta' ? r.ventaNetaCents : orden === 'piezas' ? r.piezas : orden === 'margen' ? r.margenCents : null;
  return { v, d: r.dia, k: r.keyHash };
}

/** `venta` y `piezas`: mayor primero; `margen`: menor primero, `null` al final. Desempate: día reciente y huella del artículo. */
export function compareDetailPos(a: DetailPos, b: DetailPos, orden: VentasDetalleOrden): number {
  if (a.v !== b.v && orden !== 'dia') {
    if (a.v == null) return 1;
    if (b.v == null) return -1;
    return orden === 'margen' ? a.v - b.v : b.v - a.v;
  }
  if (a.d !== b.d) return a.d > b.d ? -1 : 1;
  return a.k === b.k ? 0 : a.k < b.k ? -1 : 1;
}

/** Huella de fechas y filtros: un cursor de otra consulta (o de ayer, con `preset` relativo) no vale. `limit` sí puede cambiar. */
const filterHashOf = (q: VentasDetalleQuery) => sha(JSON.stringify([q.from, q.to, q.tipo, q.texto, q.sinCosto]));
const sign = (key: Buffer, payload: string) => createHmac('sha256', key).update(payload).digest('base64url');

export function encodeDetailCursor(key: Buffer, q: VentasDetalleQuery, pos: DetailPos): string {
  const payload = Buffer.from(JSON.stringify({ o: q.orden, f: filterHashOf(q), v: pos.v, d: pos.d, k: pos.k }), 'utf8').toString('base64url');
  return `${payload}.${sign(key, payload)}`;
}

/** Alterado, de otra herramienta (otra clave), orden, filtros o fechas ⇒ 400. Solo dice DESDE DÓNDE seguir. */
export function decodeDetailCursor(key: Buffer, q: VentasDetalleQuery, cursor: string): DetailPos {
  const fail = (): BusinessException => bad('cursor', 'invalid cursor');
  const parts = cursor.split('.');
  if (parts.length !== 2) throw fail();
  const given = Buffer.from(parts[1]);
  const expected = Buffer.from(sign(key, parts[0]));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw fail();
  const c = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { o: string; f: string } & DetailPos;
  if (c.o !== q.orden || c.f !== filterHashOf(q)) throw fail();
  return { v: c.v, d: c.d, k: c.k };
}

// ── Salida (§3) ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Stock {
  quedan: number;
  apartadas: number;
}

/** La fila que viaja: enumerada campo por campo (⛔ `keyHash` no sale). */
export function detailRowOf(r: ArticleDay, stock: Stock) {
  return {
    dia: r.dia,
    tipo: r.tipo,
    cardId: r.cardId,
    nombre: r.nombre,
    numero: r.numero,
    set: r.set,
    acabado: r.acabado,
    condicion: r.condicion,
    gradeadora: r.gradeadora,
    grado: r.grado,
    idioma: r.idioma,
    version: r.version,
    piezas: r.piezas,
    ventaNetaCents: r.ventaNetaCents,
    costoNetoCents: r.costoNetoCents,
    piezasSinCosto: r.piezasSinCosto,
    ventaNetaSinCostoCents: r.ventaNetaSinCostoCents,
    margenCents: r.margenCents,
    reembolsoCents: r.reembolsoCents,
    reembolsoSinCostoCents: r.reembolsoSinCostoCents,
    margenTrasReembolsoCents: r.margenTrasReembolsoCents,
    quedan: stock.quedan,
    apartadas: stock.apartadas,
  };
}
