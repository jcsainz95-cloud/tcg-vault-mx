'use client';

import { useQuery } from '@tanstack/react-query';
import { getMasterSetBinder } from '@/lib/api';
import { VariantDrawer, type VariantDrawerProps } from './VariantDrawer';
import { variantPriceProps } from './variant-price-props';

/**
 * BINDER-FOLIO-SIN-PRECIOS: el panel de una pieza suelta abierto POR FOLIO. La pieza no trae precios, así que se
 * leen del mismo servicio y la misma entrada de caché que el álbum (`GET /admin/inventory/master-sets/:setId`): al
 * guardar, `onChanged` invalida `master-set-binder` y los dos caminos quedan al día.
 * Solo se enseña una lectura HECHA con el panel abierto: lo que ya hubiera en memoria no se presenta como vigente,
 * y si la lectura falla se dice (con reintento) en lugar de enseñar lo anterior.
 */
export function FolioVariantDrawer({ setId, ...props }: VariantDrawerProps & { setId: string }) {
  const binder = useQuery({
    queryKey: ['master-set-binder', 'platform', null, setId],
    queryFn: () => getMasterSetBinder(setId),
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const current = binder.isFetchedAfterMount && !binder.isError ? binder.data : undefined;
  // La casilla de la carta lisa: las de producto con sello (`cardProductId`) no llevan precios.
  const cell = current?.cells.find((c) => c.cardId === props.cardId && c.cardProductId == null);
  const variant = cell?.variants.find((v) => v.finish === props.finish);
  return (
    <VariantDrawer
      {...props}
      {...(cell && variant ? variantPriceProps(cell, variant) : {})}
      pricingStatus={current ? undefined : binder.isFetching ? 'loading' : 'error'}
      onRetryPricing={() => void binder.refetch()}
    />
  );
}
