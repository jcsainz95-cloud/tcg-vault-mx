'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Banner } from '@/components/ui/Banner';
import { Input } from '@/components/ui/Input';
import { QueryState } from '@/components/ui/QueryState';
import { getPhotoSettings, patchPhotoSettings, PHOTO_MAX_COPIES_MAX, PHOTO_MAX_COPIES_MIN } from '@/lib/api/photo';

/** §FOTO-STOCK (FS-6): tope de copias por carta (`photo_max_copies_per_card`, entero 1..1000). Solo súper-admin; el operador lo ve vía `stock.cap`. */
export function PhotoSettingsView() {
  const t = useTranslations('admin.photo.stock');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['photo-settings'], queryFn: getPhotoSettings });
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? (q.data ? String(q.data.photo_max_copies_per_card) : '');
  const n = Number(value);
  const valid = /^\d+$/.test(value.trim()) && n >= PHOTO_MAX_COPIES_MIN && n <= PHOTO_MAX_COPIES_MAX;
  const save = useMutation({
    mutationFn: () => patchPhotoSettings({ photo_max_copies_per_card: n }),
    onSuccess: (r) => {
      qc.setQueryData(['photo-settings'], r);
      setDraft(null);
    },
  });
  return (
    <div className="flex max-w-md flex-col gap-4">
      <Link href="/admin/foto" className="text-sm underline">{t('back')}</Link>
      <h1 className="text-h1 font-bold">{t('settingsTitle')}</h1>
      <p className="text-sm text-muted">{t('settingsLead')}</p>
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => void q.refetch()}>
        {q.data && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) save.mutate();
            }}
          >
            <Input
              label={t('maxLabel')}
              inputMode="numeric"
              value={value}
              onChange={(e) => setDraft(e.target.value)}
              hint={t('maxHint', { min: PHOTO_MAX_COPIES_MIN, max: PHOTO_MAX_COPIES_MAX })}
              error={draft !== null && !valid ? t('maxInvalid', { min: PHOTO_MAX_COPIES_MIN, max: PHOTO_MAX_COPIES_MAX }) : undefined}
            />
            {save.isError && <Banner variant="warning" role="alert">{t('saveError')}</Banner>}
            {save.isSuccess && draft === null && <p role="status" className="text-sm text-success" data-testid="settings-saved">{t('saved')}</p>}
            <button
              type="submit"
              data-testid="settings-save"
              disabled={!valid || save.isPending || draft === null}
              className="min-h-[48px] bg-accent px-4 text-xs uppercase tracking-[0.16em] text-accent-fg disabled:bg-surface disabled:text-muted"
            >
              {save.isPending ? t('saving') : t('save')}
            </button>
          </form>
        )}
      </QueryState>
    </div>
  );
}
