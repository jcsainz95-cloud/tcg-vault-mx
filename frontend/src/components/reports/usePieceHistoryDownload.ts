'use client';

import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useErrorMessage } from '@/components/ui/QueryState';
import { asApiError } from '@/lib/api-client';
import { downloadInventoryLog } from '@/lib/api/inventory-log';

/** Descarga del historial de piezas (§BITACORA §4) con su texto de error; la comparten la tarjeta y el detalle. */
export function usePieceHistoryDownload() {
  const t = useTranslations('admin.pieceHistory');
  const getError = useErrorMessage('operator');
  const mutation = useMutation({ mutationFn: downloadInventoryLog });
  const errorText = !mutation.isError
    ? null
    : asApiError(mutation.error)?.code === 'EXPORT_TOO_LARGE'
      ? t('errors.tooMany')
      : getError(mutation.error);
  return { download: mutation.mutate, isPending: mutation.isPending, reset: mutation.reset, errorText };
}
