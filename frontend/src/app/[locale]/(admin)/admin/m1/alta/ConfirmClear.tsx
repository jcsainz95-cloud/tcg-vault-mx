'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';

/** AL-28: «Vaciar lote» siempre pide confirmación. */
export function ConfirmClear({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  const t = useTranslations('admin.lot');
  const tm = useTranslations('admin.m1');
  const tc = useTranslations('common');
  return (
    <div role="alertdialog" aria-label={tm('batchClear')} className="flex flex-wrap items-center gap-3 border border-accent p-3 text-sm">
      <span>{t('confirmClear')}</span>
      <Button size="sm" variant="secondary" onClick={onYes}>
        {t('confirmClearYes')}
      </Button>
      <Button size="sm" variant="ghost" onClick={onNo}>
        {tc('cancel')}
      </Button>
    </div>
  );
}
