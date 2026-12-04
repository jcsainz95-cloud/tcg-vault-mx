import { pieceDisplayIdentityOf } from './piece-display-identity';
import { upgradeSealedImageUrl } from '../modules/inventory/sealed-image-host';

/** Imagen de una línea para el admin: sellado ⇒ foto de la caja (resolutor único, `_in_1000x1000`); carta ⇒ grande → chica. */
export function adminLineImageUrl(
  item: { productType: 'sealed' | 'single' | 'graded' | string; sealedImageUrl: string | null; sealedProductName: string | null; sealedProduct: { name: string; imageUrl: string | null } | null },
  card: { name?: string; imageSmallUrl: string | null; imageLargeUrl: string | null } | undefined,
): string | null {
  if (item.productType === 'sealed') {
    const d = pieceDisplayIdentityOf({ ...item, productType: 'sealed', card: card ? { name: card.name ?? '', imageSmallUrl: card.imageSmallUrl } : null });
    return upgradeSealedImageUrl(d.imageSmallUrl);
  }
  return card?.imageLargeUrl ?? card?.imageSmallUrl ?? null;
}
