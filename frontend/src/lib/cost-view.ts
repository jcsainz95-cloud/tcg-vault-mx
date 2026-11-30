import type { SkuCostDTO } from '@/types/contract';

/**
 * §MS: precio final de tienda (IVA y comisión incluidos, puerta `salesFor`) de un SKU del `costView`. Vive en `lib/` y no
 * en el componente porque el candado `frontend-never-multiplies` prohíbe nombrar el campo `salePriceCents` en
 * `components/` (el del cajón del binder es el único hueco reconocido). Solo lee; ⛔ no calcula.
 */
export const skuSalePriceCents = (sku: SkuCostDTO): number | null => sku.salePriceCents;
