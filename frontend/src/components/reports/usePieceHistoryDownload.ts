'use client';

import { useIsMutating, useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useErrorMessage } from '@/components/ui/QueryState';
import { asApiError } from '@/lib/api-client';
import { downloadInventoryLog } from '@/lib/api/inventory-log';

const MUTATION_KEY = ['piece-history-download'];

/** Descarga del historial de piezas (§BITACORA §4) con su texto de error; la comparten la tarjeta y el detalle. */
export function usePieceHistoryDownload() {
  const t = useTranslations('admin.pieceHistory');
  const getError = useErrorMessage('operator');
  const mutation = useMutation({ mutationKey: MUTATION_KEY, mutationFn: downloadInventoryLog });
  // Una sola a la vez desde esta pantalla, la haya lanzado el botón que sea (sigue contando mientras reintenta).
  const busy = useIsMutating({ mutationKey: MUTATION_KEY }) > 0;
  const code = asApiError(mutation.error)?.code;
  const errorText = !mutation.isError
    ? null
    : code === 'EXPORT_TOO_LARGE'
      ? t('errors.tooMany')
      : code === 'EXPORT_BUSY'
        ? t('errors.busy')
        : getError(mutation.error);
  return { download: mutation.mutate, isPending: mutation.isPending, busy, reset: mutation.reset, errorText };
}
