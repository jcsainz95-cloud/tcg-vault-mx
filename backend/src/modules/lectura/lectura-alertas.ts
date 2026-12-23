/**
 * lectura-alertas.ts — 🔒💰 §LECTURA-2 lote E (API_CONTRACT_LECTURA_2E): la parte PURA de `alertas`. «Carta», antigüedad, ventas
 * bajo costo y filas del freno. ⛔ No calcula precios: la venta es el reparto de `ventas_detalle`, el costo el de la pieza y el
 * freno llega ya calculado por la pantalla «Frenadas por costo». ⛔ Cero datos personales: toda fila se enumera campo por campo.
 * Dinero en centavos MXN enteros; `null` = no se sabe o no aplica.
 */
import type { CardLanguage, Finish, GradingCompany, ProductType, RawCondition } from '@prisma/client';
import { toMexicoCityDateKey } from '../../common/business-days';
import { daysBetween, type Ymd } from '../sales-analytics/sales-period';
import type { CostFloorPieceDTO, CostFloorSkuDTO } from '../pricing/cost-floor-admin.service';
import { articleIdentityOf, groupKeyOf, hasKnownCost, sha, type IdentityPiece, type LightPiece } from './lectura-inventario';
import { saleSharesOf, type SoldOrder } from './lectura-ventas-detalle';

export const ALERTAS_LIMIT = 50;

/** `preset` de `ventas` con el que se miden las ventas bajo costo: hoy y los 29 días anteriores (México). */
export const ALERTAS_VENTAS_PRESET = 'last30';

export type Identity = ReturnType<typeof articleIdentityOf>;

/** «Carta» (§1): la identidad de `inventario` sin `cardId`. */
export function cartaOf(i: Identity) {
  return {
    tipo: i.tipo,
    nombre: i.nombre,
    numero: i.numero,
    set: i.set,
    acabado: i.acabado,
    condicion: i.condicion,
    gradeadora: i.gradeadora,
    grado: i.grado,
    idioma: i.idioma,
    version: i.version,
  };
}

/** Lo que una cola de precios sabe de un artículo (no tiene pieza). */
export interface VariantRef {
  cardId: string;
  productType: ProductType;
  gradeKey: string;
  finish: Finish;
  /** `PendingPriceEntry` y el SKU del freno guardan el número de producto; `PriceReviewCase`, el id interno (`CardProduct.id`). */
  cardProductId: number | string | null;
  sealedProductId: string | null;
  /** `null` = la fila no lo guarda (casos de revisión). */
  language: CardLanguage | null;
}

export interface VariantCatalog {
  cards: ReadonlyMap<string, LightPiece['card']>;
  /** Por número de producto o por id interno, según lo que guarde la fila. */
  products: ReadonlyMap<number | string, NonNullable<LightPiece['cardProduct']> & { tcgplayerProductId: number }>;
  sealed: ReadonlyMap<string, NonNullable<LightPiece['sealedProduct']>>;
}

/** Las partes de `gradeKey` (`buildGradeKey`): `raw:NM` · `graded:PSA:10` · `sealed…`. Lo que no viene queda `null`. */
function gradeParts(productType: ProductType, gradeKey: string) {
  const [, a, b] = gradeKey.split(':');
  return {
    rawCondition: productType === 'raw' ? ((a as RawCondition | undefined) ?? null) : null,
    gradingCompany: productType === 'graded' ? ((a as GradingCompany | undefined) ?? null) : null,
    gradeValue: productType === 'graded' ? (b ?? null) : null,
  };
}

export function variantIdentityOf(v: VariantRef, cat: VariantCatalog): Identity {
  const card = cat.cards.get(v.cardId) ?? { name: '', number: '', set: { name: '' } };
  const product = v.cardProductId != null ? cat.products.get(v.cardProductId) : undefined;
  const source: IdentityPiece = {
    productType: v.productType,
    cardId: v.cardId,
    card,
    sealedProduct: (v.sealedProductId != null ? cat.sealed.get(v.sealedProductId) : undefined) ?? null,
    sealedProductName: null,
    sealedCondition: null,
    finish: v.finish,
    ...gradeParts(v.productType, v.gradeKey),
    language: v.language ?? 'en',
    cardProductId: product?.tcgplayerProductId ?? null,
    cardProduct: product ?? null,
  };
  const identity = articleIdentityOf(source);
  return v.language == null ? { ...identity, idioma: null as unknown as CardLanguage } : identity;
}

/** Días de calendario de México desde `since` hasta `today`. */
export const ageDays = (since: Date, today: Ymd) => daysBetween(toMexicoCityDateKey(since), today);

// ── Ventas bajo costo (§3) ───────────────────────────────────────────────────────────────────────────────────────────────────

interface LossCell {
  dia: Ymd;
  keyHash: string;
  rep: LightPiece;
  piezas: number;
  ventaNetaCents: number;
  costoNetoCents: number;
}

/** Cada renglón se juzga solo: entra si su venta neta < su costo neto. Sin costo nunca entra (se cuenta aparte). */
export function salesBelowCost(orders: readonly SoldOrder[]) {
  const cells = new Map<string, LossCell>();
  let piezasSinCosto = 0;
  let ventaNetaSinCostoCents = 0;
  for (const o of orders) {
    const dia = toMexicoCityDateKey(o.settledAt);
    const { share } = saleSharesOf(o);
    for (const it of o.items) {
      const sale = share.get(it.id)!;
      if (!hasKnownCost(it.piece)) {
        piezasSinCosto += 1;
        ventaNetaSinCostoCents += sale;
        continue;
      }
      const cost = it.piece.acquisitionCostCents! - it.piece.acquisitionCostIvaCents;
      if (sale >= cost) continue;
      const keyHash = sha(groupKeyOf(it.piece));
      const id = `${dia}${keyHash}`;
      let c = cells.get(id);
      if (!c) {
        c = { dia, keyHash, rep: it.piece, piezas: 0, ventaNetaCents: 0, costoNetoCents: 0 };
        cells.set(id, c);
      }
      // Representante: la pieza más vieja (de ella salen nombre y atributos, como en `ventas_detalle`).
      if (it.piece.createdAt < c.rep.createdAt || (it.piece.createdAt.getTime() === c.rep.createdAt.getTime() && it.piece.id < c.rep.id)) c.rep = it.piece;
      c.piezas += 1;
      c.ventaNetaCents += sale;
      c.costoNetoCents += cost;
    }
  }
  const lossOf = (c: LossCell) => c.costoNetoCents - c.ventaNetaCents;
  const sorted = [...cells.values()].sort((a, b) => lossOf(b) - lossOf(a) || (a.dia === b.dia ? (a.keyHash < b.keyHash ? -1 : 1) : a.dia > b.dia ? -1 : 1));
  const sum = (f: (c: LossCell) => number) => sorted.reduce((acc, c) => acc + f(c), 0);
  return {
    piezas: sum((c) => c.piezas),
    ventaNetaCents: sum((c) => c.ventaNetaCents),
    costoNetoCents: sum((c) => c.costoNetoCents),
    perdidaCents: sum(lossOf),
    piezasSinCosto,
    ventaNetaSinCostoCents,
    totalFilas: sorted.length,
    filas: sorted.slice(0, ALERTAS_LIMIT).map((c) => ({
      dia: c.dia,
      ...cartaOf(articleIdentityOf(c.rep)),
      piezas: c.piezas,
      ventaNetaCents: c.ventaNetaCents,
      costoNetoCents: c.costoNetoCents,
      perdidaCents: lossOf(c),
    })),
  };
}

// ── Freno por costo (§4) ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** `price_evidence_mode` guardado → como viaja en `porEvidencia.modo` (§2). */
export const EVIDENCIA_MODOS = { off: 'apagada', shadow: 'vigilando', on: 'activa' } as const;

export const FRENO_MODOS = { off: 'apagado', shadow: 'prueba', on: 'encendido' } as const;

/** Una tarjeta de la pantalla «Frenadas por costo» con los nombres de §4. */
export function brakeRowOf(item: CostFloorSkuDTO | CostFloorPieceDTO, identity: Identity) {
  const sku = item.kind === 'sku' ? item : null;
  return {
    ...cartaOf(identity),
    clase: item.kind === 'sku' ? ('producto' as const) : ('pieza' as const),
    estado: item.status === 'blocked' ? ('frenada' as const) : ('liberada' as const),
    piezas: sku ? sku.piecesCount : 1,
    costoNetoPromedioCents: item.avgCostNetCents,
    mercadoCents: item.marketPriceCents,
    precioPropioCents: item.kind === 'piece' ? item.ownPriceCents : null,
    minimoCents: item.minPriceCents ?? null,
    perdidaTotalCents: item.estLossTotalCents,
    piezasSinCosto: sku ? sku.zeroCostPieces : null,
    costoDudoso: sku ? sku.suspect : null,
  };
}
