/**
 * cost-capture.ts — §PISO-COSTO F0b (API_CONTRACT_MOTOR_PRECIO «Costo desconocido»): UNA definición de «costo desconocido» y de la
 * clave de SKU que cuenta `zeroCostPieces`. La lista «Piezas sin costo», el conteo por SKU del panel (F1) y el promedio de costo
 * leen ESTE predicado; dos definiciones de «sin costo» es como una pieza sale de la lista pero sigue contando como hueco.
 */
import { Prisma } from '@prisma/client';

/**
 * Pieza de PLATAFORMA en existencia (`in_stock | listed`), raw (v1: graded y sellado fuera), con costo DESCONOCIDO:
 *  - `acquisitionCostCents IS NULL`, o
 *  - `acquisitionCostCents = 0` SIN la marca `costExplicit` (0 histórico o de un camino que no lo confirmó).
 * Un `0` con `costExplicit = true` es un REGALO/promo tecleado a propósito: NO es desconocido (queda fuera de la lista).
 */
export const UNKNOWN_COST_WHERE: Prisma.InventoryItemWhereInput = {
  ownerType: 'platform',
  status: { in: ['in_stock', 'listed'] },
  productType: 'raw',
  OR: [{ acquisitionCostCents: null }, { acquisitionCostCents: 0, costExplicit: false }],
};

/** Clave de SKU de PISO_COSTO §1: `(cardId, productType=raw, finish, language, cardProductId|null)`, sin condición. */
export function costSkuKeyOf(p: { cardId: string; finish: string; language: string; cardProductId: number | null }): string {
  return `${p.cardId}|raw|${p.finish}|${p.language}|${p.cardProductId ?? ''}`;
}

/** Cuántas piezas de costo desconocido hay por SKU (el `zeroCostPieces` de cada SKU). Una consulta agrupada. */
export async function zeroCostPiecesBySku(db: {
  inventoryItem: { groupBy: (args: never) => Promise<unknown> };
}): Promise<Map<string, number>> {
  const rows = (await db.inventoryItem.groupBy({
    by: ['cardId', 'finish', 'language', 'cardProductId'],
    where: UNKNOWN_COST_WHERE,
    _count: { _all: true },
  } as never)) as { cardId: string; finish: string; language: string; cardProductId: number | null; _count: { _all: number } }[];
  return new Map(rows.map((r) => [costSkuKeyOf(r), r._count._all]));
}

/** Lo mínimo que se lee de una pieza para el costo del SKU. */
export interface CostPiece {
  ownerType: string;
  status: string;
  productType: string;
  acquisitionCostCents: number | null;
  acquisitionCostIvaCents: number;
  costExplicit: boolean;
}

export interface SkuCostStats {
  /** `C` = `round(Σ costo neto / n)` sobre las piezas con costo neto > 0; `null` si no hay ninguna (el SKU no se evalúa). */
  avgCostNetCents: number | null;
  minCostCents: number | null;
  maxCostCents: number | null;
  /** Piezas que ENTRAN al promedio (n). */
  piecesCount: number;
  /** Piezas de costo desconocido (fuera del promedio, `UNKNOWN_COST_WHERE`): el `zeroCostPieces` del SKU. */
  zeroCostPieces: number;
}

/** Costo neto de la pieza (PISO_COSTO §1): bruto − IVA acreditable congelado; histórico sin crédito ⇒ neto = bruto. `null` = sin costo. */
export function netCostCentsOf(p: Pick<CostPiece, 'acquisitionCostCents' | 'acquisitionCostIvaCents'>): number | null {
  return p.acquisitionCostCents == null ? null : p.acquisitionCostCents - p.acquisitionCostIvaCents;
}

/** ¿La pieza cuenta como existencia del SKU? (plataforma, raw, `in_stock | listed`; `reserved`/en pedido NO cuentan ni se tocan.) */
export function isStockPiece(p: Pick<CostPiece, 'ownerType' | 'status' | 'productType'>): boolean {
  return p.ownerType === 'platform' && p.productType === 'raw' && (p.status === 'in_stock' || p.status === 'listed');
}

/**
 * ⭐ §PISO-COSTO §1 (definiciones cerradas), aritmética ENTERA: el costo promedio neto del SKU y sus piezas de costo desconocido, sobre las
 * piezas que se le pasan (las de UN SKU). Costo ≤ 0 (neto) NO entra al promedio — ni el desconocido ni el regalo (`costExplicit` con 0);
 * solo el desconocido (`NULL`, o 0 sin `costExplicit`) cuenta en `zeroCostPieces`. Cada pieza es 1 unidad.
 */
export function skuCostStats(pieces: readonly CostPiece[]): SkuCostStats {
  let sum = 0;
  let n = 0;
  let min: number | null = null;
  let max: number | null = null;
  let zero = 0;
  for (const p of pieces) {
    if (!isStockPiece(p)) continue;
    const net = netCostCentsOf(p);
    if (net == null || net <= 0) {
      if (p.acquisitionCostCents == null || (p.acquisitionCostCents === 0 && !p.costExplicit)) zero += 1;
      continue;
    }
    sum += net;
    n += 1;
    min = min == null ? net : Math.min(min, net);
    max = max == null ? net : Math.max(max, net);
  }
  return { avgCostNetCents: n === 0 ? null : Math.round(sum / n), minCostCents: min, maxCostCents: max, piecesCount: n, zeroCostPieces: zero };
}
