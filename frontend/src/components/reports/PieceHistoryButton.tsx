'use client';

import { useTranslations } from 'next-intl';
import { DownloadCloud } from 'lucide-react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { usePieceHistoryDownload } from './usePieceHistoryDownload';

/** Detalle de pieza: «Descargar historial de esta pieza» (§BITACORA §4, solo súper-admin: lo decide quien lo monta). */
export function PieceHistoryButton({ folio }: { folio: string }) {
  const t = useTranslations('admin.pieceHistory');
  const { download, isPending, busy, errorText } = usePieceHistoryDownload();
  return (
    <>
      <div>
        <Button variant="secondary" size="sm" loading={isPending} disabled={busy} onClick={() => download({ folio })}>
          <DownloadCloud size={16} aria-hidden /> {t('downloadPiece')}
        </Button>
      </div>
      {errorText && <Banner variant="danger" role="alert">{errorText}</Banner>}
    </>
  );
}
