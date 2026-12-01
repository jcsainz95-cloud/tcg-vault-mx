'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { updateSettings } from '@/lib/api';
import { COST_FLOOR_KEY, getCostFloorCount, type CostFloorCountDTO, type CostFloorMode } from '@/lib/api/cost-floor';
import { useIsOwner } from '../../_owner/useIsOwner';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { cn } from '@/lib/cn';

const MODES: readonly CostFloorMode[] = ['off', 'shadow', 'on'];

/** Confirmación abierta: `enable` lee `/count` AHORA (PC-38 c); `disable` solo avisa (d). */
type Confirm =
  | { kind: 'enable'; target: CostFloorMode; state: 'loading' | 'error' | 'ready'; count?: CostFloorCountDTO }
  | { kind: 'disable'; target: CostFloorMode };

/**
 * §PISO-COSTO PC-38 — el interruptor del freno por costo (`cost_floor_mode`), solo la cuenta del dueño (`useIsOwner`; autoriza el servidor).
 * El modo vigente sale de `GET /admin/cost-floor/count`; se guarda con el `PUT /admin/settings` de siempre (`costFloorMode`).
 * ⛔ Cifras del servidor tal cual (el front no suma). `off ↔ shadow` guarda directo; a `on` pide confirmar con `/count`
 * leído al abrir (si falla no se puede confirmar; se reintenta al reabrir); salir de `on` avisa antes de guardar.
 */
export function CostFloorModeSection() {
  const t = useTranslations('admin.m10.costFloorMode');
  const tc = useTranslations('common');
  const { isOwner } = useIsOwner();
  const qc = useQueryClient();
  const getError = useErrorMessage('operator');
  const [draft, setDraft] = useState<CostFloorMode | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  const current = useQuery({
    queryKey: [...COST_FLOOR_KEY, 'count'],
    queryFn: () => getCostFloorCount(),
    enabled: isOwner,
    retry: false,
  });

  const save = useMutation({
    mutationFn: (mode: CostFloorMode) => updateSettings({ costFloorMode: mode }),
    onSuccess: () => {
      setConfirm(null);
      setDraft(null);
      void qc.invalidateQueries({ queryKey: COST_FLOOR_KEY });
      void qc.invalidateQueries({ queryKey: ['admin-settings'] });
    },
    onError: () => setConfirm(null),
  });

  if (!isOwner) return null;

  const saved = current.data?.mode;
  const value = draft ?? saved ?? null;
  const dirty = draft !== null && draft !== saved;

  async function openEnable(target: CostFloorMode) {
    setConfirm({ kind: 'enable', target, state: 'loading' });
    try {
      const count = await getCostFloorCount();
      setConfirm((c) => (c && c.kind === 'enable' ? { ...c, state: 'ready', count } : c));
    } catch {
      setConfirm((c) => (c && c.kind === 'enable' ? { ...c, state: 'error' } : c));
    }
  }

  function onSave() {
    if (!dirty || !draft || !saved) return;
    save.reset();
    if (draft === 'on') void openEnable(draft);
    else if (saved === 'on') setConfirm({ kind: 'disable', target: draft });
    else save.mutate(draft);
  }

  const canConfirm = confirm?.kind === 'disable' || (confirm?.kind === 'enable' && confirm.state === 'ready');

  return (
    <section className="flex flex-col gap-3" data-testid="cost-floor-mode-section" id="freno-costo">
      <h2 className="text-h2 font-semibold">{t('title')}</h2>
      <p className="text-sm text-muted">{t('note')}</p>
      <QueryState isLoading={current.isLoading} isError={current.isError} error={current.error} onRetry={() => current.refetch()}>
        {saved && (
          <div className="flex flex-col gap-4 rounded-lg border border-primary/40 bg-surface p-4">
            <p className="text-sm" data-testid="cost-floor-mode-current">
              {t('current', { mode: t(`mode.${saved}.label`) })}
            </p>
            <fieldset className="flex flex-col gap-2">
              <legend className="eyebrow mb-1">{t('legend')}</legend>
              {MODES.map((m) => (
                <label
                  key={m}
                  className={cn(
                    'flex min-h-[44px] cursor-pointer items-start gap-3 border border-border px-3 py-2 focus-within:shadow-focus',
                    value === m && 'border-text',
                  )}
                >
                  <input
                    type="radio"
                    name="cost-floor-mode"
                    value={m}
                    checked={value === m}
                    onChange={() => setDraft(m)}
                    className="mt-1"
                    data-testid={`cost-floor-mode-${m}`}
                  />
                  <span className="flex flex-col">
                    <span className="text-sm font-medium">{t(`mode.${m}.label`)}</span>
                    <span className="text-sm text-muted">{t(`mode.${m}.help`)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="flex items-center gap-3">
              <Button disabled={!dirty} loading={save.isPending} onClick={onSave} data-testid="cost-floor-mode-save">
                {t('save')}
              </Button>
              {dirty && (
                <Button variant="ghost" onClick={() => setDraft(null)}>
                  {tc('cancel')}
                </Button>
              )}
            </div>
            {save.isSuccess && (
              <Banner variant="success" role="status">
                {t('saved')}
              </Banner>
            )}
            {save.isError && (
              <Banner variant="danger" role="alert">
                {getError(save.error)}
              </Banner>
            )}
          </div>
        )}
      </QueryState>

      <Modal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm?.kind === 'disable' ? t('disable.title') : t('enable.title')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              {tc('cancel')}
            </Button>
            <Button
              disabled={!canConfirm}
              loading={save.isPending}
              onClick={() => confirm && save.mutate(confirm.target)}
              data-testid="cost-floor-mode-confirm"
            >
              {confirm?.kind === 'disable' ? t('disable.confirm') : t('enable.confirm')}
            </Button>
          </>
        }
      >
        {confirm?.kind === 'disable' && (
          <p className="text-sm" data-testid="cost-floor-mode-disable-note">
            {t('disable.body')}
          </p>
        )}
        {confirm?.kind === 'enable' && (
          <div className="flex flex-col gap-2 text-sm" data-testid="cost-floor-mode-enable-body">
            {confirm.state === 'loading' && <p className="text-muted">{tc('loading')}</p>}
            {confirm.state === 'error' && (
              <Banner variant="danger" role="alert">
                {t('enable.countError')}
              </Banner>
            )}
            {confirm.state === 'ready' && confirm.count && (
              <>
                <p data-testid="cost-floor-mode-counts">
                  {confirm.count.blocked === 0 && confirm.count.blockedPieces === 0
                    ? t('enable.none')
                    : t('enable.counts', { products: confirm.count.blocked, pieces: confirm.count.blockedPieces })}
                </p>
                <p className="text-muted">{t('enable.review')}</p>
              </>
            )}
          </div>
        )}
      </Modal>
    </section>
  );
}
