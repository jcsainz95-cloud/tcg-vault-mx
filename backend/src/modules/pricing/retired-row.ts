/**
 * §EVIDENCIA-L3 R7/R9 — «¿la fila es de un precio fijo ya RETIRADO?». UNA definición para el lector, el escritor (`listing-price.service.ts`) y el
 * apartado del freno (`cost-floor.service.ts`); archivo aparte para que ambos la importen sin ciclo.
 */
import type { ListingPrice } from '@prisma/client';
import { manualSaleOf } from '../../common/money';
import type { ManualSaleInput } from '../../common/money';
import { isDefaultVersion } from '../../common/card-version';
import { variantKey } from '../../common/variant-key';
import { isOwnerPriceDecision } from './cost-floor';
import type { SaleDecisionBatch, SaleDecisionService, SaleItem, VersionPiece } from './sale-decision.service';

/** Lo que se lee de una pieza para saber si hoy tiene precio fijo (una `SaleItem` lo cumple; el apartado lee solo esas columnas). */
export type FixedPricePiece = VersionPiece & ManualSaleInput;

/**
 * §EVIDENCIA-FALLA PE-19 «precio fijo» de VENTA: precio a mano de la pieza o `sellOverrideCents` (> 0, como lo lee el cuerpo único) de su
 * variante. Bounty y precio de compra no cuentan. El override de variante es de la versión (en, sin liga), D-IDS-L.
 */
export function hasFixedSalePrice(decider: SaleDecisionService, item: FixedPricePiece, batch: Pick<SaleDecisionBatch, 'stamps' | 'variantOverrides'>): boolean {
  if (manualSaleOf(item) != null) return true;
  if (!isDefaultVersion(decider.versionOf(item, batch))) return false;
  const k = decider.refKeyOf(item);
  return k != null && (batch.variantOverrides.get(variantKey(k))?.sellOverrideCents ?? 0) > 0;
}

/**
 * §EVIDENCIA-L3 R7 — la fila RETIRADA: raw `priced` con un precio del dueño (`override` sin `fixedDisplayCents`; un mínimo del freno SÍ lo trae) y
 * la pieza hoy sin precio fijo. No es vigente en ningún modo: ni se exhibe, ni se cobra, ni se conserva, ni cuenta en el apartado (R9).
 */
export function isRetiredRow(
  item: Pick<SaleItem, 'productType'>,
  row: Pick<ListingPrice, 'status' | 'priceBasis' | 'fixedDisplayCents'>,
  hasFixed: boolean,
): boolean {
  return (
    item.productType === 'raw' &&
    !hasFixed &&
    row.status === 'priced' &&
    row.priceBasis != null &&
    isOwnerPriceDecision({ priceBasis: row.priceBasis, fixedDisplayCents: row.fixedDisplayCents })
  );
}
