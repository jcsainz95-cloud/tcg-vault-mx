'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Banner } from '@/components/ui/Banner';
import { Input } from '@/components/ui/Input';
import { QueryState } from '@/components/ui/QueryState';
import {
  BUYLIST_OPEN_DEFAULT,
  BUYLIST_OPEN_MAX,
  BUYLIST_OPEN_MIN,
  getPhotoSettings,
  patchPhotoSettings,
  PHOTO_MAX_COPIES_MAX,
  PHOTO_MAX_COPIES_MIN,
  type PhotoSettingsPatch,
} from '@/lib/api/photo';

/** §FOTO-STOCK (FS-6, FS-24): tope de copias por carta (`photo_max_copies_per_card`, 1..1000) y máximo de solicitudes de venta abiertas por cliente (`buylist_max_open_requests`, 1..20). Solo súper-admin; el operador ve el tope vía `stock.cap`. */
export function PhotoSettingsView() {
  const t = useTranslations('admin.photo.stock');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['photo-settings'], queryFn: getPhotoSettings });
  const [draft, setDraft] = useState<string | null>(null);
  const [openDraft, setOpenDraft] = useState<string | null>(null);
  const value = draft ?? (q.data ? String(q.data.photo_max_copies_per_card) : '');
  const openValue = openDraft ?? (q.data ? String(q.data.buylist_max_open_requests ?? BUYLIST_OPEN_DEFAULT) : '');
  const n = Number(value);
  const openN = Number(openValue);
  const valid = /^\d+$/.test(value.trim()) && n >= PHOTO_MAX_COPIES_MIN && n <= PHOTO_MAX_COPIES_MAX;
  const openValid = /^\d+$/.test(openValue.trim()) && openN >= BUYLIST_OPEN_MIN && openN <= BUYLIST_OPEN_MAX;
  const dirty = draft !== null || openDraft !== null;
  const save = useMutation({
    // PATCH parcial: solo viaja lo que se tocó.
    mutationFn: () => {
      const body: PhotoSettingsPatch = {};
      if (draft !== null) body.photo_max_copies_per_card = n;
      if (openDraft !== null) body.buylist_max_open_requests = openN;
      return patchPhotoSettings(body);
    },
    onSuccess: (r) => {
      qc.setQueryData(['photo-settings'], r);
      setDraft(null);
      setOpenDraft(null);
    },
  });
  const canSave = dirty && (draft === null || valid) && (openDraft === null || openValid);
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
              if (canSave) save.mutate();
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
            <Input
              label={t('openLabel')}
              inputMode="numeric"
              value={openValue}
              onChange={(e) => setOpenDraft(e.target.value)}
              hint={t('openHint', { min: BUYLIST_OPEN_MIN, max: BUYLIST_OPEN_MAX })}
              error={openDraft !== null && !openValid ? t('maxInvalid', { min: BUYLIST_OPEN_MIN, max: BUYLIST_OPEN_MAX }) : undefined}
            />
            {save.isError && <Banner variant="warning" role="alert">{t('saveError')}</Banner>}
            {save.isSuccess && !dirty && <p role="status" className="text-sm text-success" data-testid="settings-saved">{t('saved')}</p>}
            <button
              type="submit"
              data-testid="settings-save"
              disabled={!canSave || save.isPending}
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
