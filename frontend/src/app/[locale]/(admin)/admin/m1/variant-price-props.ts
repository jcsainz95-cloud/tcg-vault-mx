import type { MasterSetCardCellDTO, MasterSetVariantDTO } from '@/types/contract';

/**
 * Lo que el panel de la variante toma de su casilla del set (compra, venta, bounty y mercado). Lo usan los dos
 * caminos —la teja del álbum y el folio— para que enseñen lo mismo.
 */
export function variantPriceProps(cell: MasterSetCardCellDTO, variant: MasterSetVariantDTO) {
  return {
    pricing: variant.pricing,
    marketRefCents:
      variant.marketReferenceMxnCents !== undefined ? variant.marketReferenceMxnCents : cell.marketReferenceMxnCents ?? null,
    marketCapturedDate: variant.capturedDate ?? null,
  };
}
