'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getSettings, updateSettings } from '@/lib/api';
import { PRICE_EVIDENCE_KEY, getPriceEvidenceStatus } from '@/lib/api/price-evidence';
import type { PriceEvidenceMode, PriceEvidenceStatusDTO, ThinMarketSellPolicy } from '@/types/contract';
import { useIsOwner } from '../../_owner/useIsOwner';
import { PriceEvidenceFailureNotice } from '../../_price-evidence/PriceEvidenceFailureNotice';
import { useHashArrival } from './useHashArrival';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { cn } from '@/lib/cn';

const MODES: readonly PriceEvidenceMode[] = ['off', 'shadow', 'on'];
const POLICIES: readonly ThinMarketSellPolicy[] = ['listado', 'alto'];
const COUNT_KEYS = ['coherente', 'respaldada', 'sinRespaldo', 'sinVerificar', 'mercadoBajo'] as const;

/** Confirmación abierta: `enable` lee el estado AHORA para mostrar `wouldChange`; `disable` solo avisa. */
type Confirm =
  | {
      kind: 'enable';
      state: 'loading' | 'error' | 'ready';
      status?: PriceEvidenceStatusDTO;
    }
  | { kind: 'disable'; target: PriceEvidenceMode };

/**
 * §PRECIO-EVIDENCIA PE-15 — «Precios con evidencia»: modo (`priceEvidenceMode`) y política de cartas raras propias
 * (`thinMarketSellPolicy`), solo la cuenta del dueño (`useIsOwner`; autoriza el servidor). Estado de
 * `GET /admin/pricing/evidence/status`; se guarda con el `PUT /admin/settings` de siempre.
 * §EVIDENCIA-L5: el modo vigente (y lo que decide guardar) viene de los ajustes, no del informe: se puede cambiar
 * aunque el informe falle. Encima, el aviso de falla; con `#precios-evidencia`, `useHashArrival` la deja a la vista.
 * ⛔ Cifras del servidor tal cual (el front no suma). A «Encendida» pide confirmar con `wouldChange` leído al abrir;
 * salir de «Encendida» avisa antes de guardar. Valor inválido ⇒ 422 `VALIDATION` por el manejo de errores común.
 */
export function PriceEvidenceSection() {
  const t = useTranslations('admin.m10.priceEvidence');
  const tc = useTranslations('common');
  const locale = useLocale();
  const { isOwner } = useIsOwner();
  const qc = useQueryClient();
  const getError = useErrorMessage('operator');
  const [modeDraft, setModeDraft] = useState<PriceEvidenceMode | null>(null);
  const [policyDraft, setPolicyDraft] = useState<ThinMarketSellPolicy | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  useHashArrival('precios-evidencia');

  // §EVIDENCIA-L5 regla 7: «Guardar» se deshabilita (o el diálogo se desmonta) y el foco caería en la página. Pasa al
  // radio guardado, salvo que la persona ya esté en otro control.
  const sectionRef = useRef<HTMLElement>(null);
  const [savedRadio, setSavedRadio] = useState<string | null>(null);
  useEffect(() => {
    if (!savedRadio) return;
    const active = document.activeElement;
    if (!active || active === document.body || (active as HTMLButtonElement).disabled) {
      sectionRef.current?.querySelector<HTMLInputElement>(`[data-testid="${savedRadio}"]`)?.focus();
    }
    setSavedRadio(null);
  }, [savedRadio]);

  // La misma consulta que ya hace la página: no añade petición.
  const settings = useQuery({ queryKey: ['admin-settings'], queryFn: getSettings });

  const current = useQuery({
    queryKey: [...PRICE_EVIDENCE_KEY, 'status'],
    queryFn: () => getPriceEvidenceStatus(),
    enabled: isOwner,
    retry: false,
  });

  const done = () => {
    setConfirm(null);
    void qc.invalidateQueries({ queryKey: PRICE_EVIDENCE_KEY });
    void qc.invalidateQueries({ queryKey: ['admin-settings'] });
  };
  const saveMode = useMutation({
    mutationFn: (mode: PriceEvidenceMode) => updateSettings({ priceEvidenceMode: mode }),
    onSuccess: (_res, mode) => {
      // La marca queda en lo ENVIADO mientras llega la relectura: se escribe antes de soltar el borrador.
      qc.setQueryData<Awaited<ReturnType<typeof getSettings>>>(['admin-settings'], (old) => old && { ...old, priceEvidenceMode: mode });
      setModeDraft(null);
      setSavedRadio(`price-evidence-mode-${mode}`);
      done();
    },
    onError: () => setConfirm(null),
  });
  const savePolicy = useMutation({
    mutationFn: (p: ThinMarketSellPolicy) => updateSettings({ thinMarketSellPolicy: p }),
    onSuccess: (_res, sellPolicy) => {
      qc.setQueryData<PriceEvidenceStatusDTO>([...PRICE_EVIDENCE_KEY, 'status'], (old) => old && { ...old, sellPolicy });
      setPolicyDraft(null);
      setSavedRadio(`price-evidence-policy-${sellPolicy}`);
      done();
    },
  });

  if (!isOwner) return null;

  const s = current.data;
  const savedMode = settings.data?.priceEvidenceMode;
  const modeValue = modeDraft ?? savedMode ?? null;
  const modeDirty = modeDraft !== null && savedMode !== undefined && modeDraft !== savedMode;
  const policyValue = policyDraft ?? s?.sellPolicy ?? null;
  const policyDirty = policyDraft !== null && policyDraft !== s?.sellPolicy;

  async function openEnable() {
    setConfirm({ kind: 'enable', state: 'loading' });
    try {
      const status = await getPriceEvidenceStatus();
      setConfirm((c) => (c && c.kind === 'enable' ? { ...c, state: 'ready', status } : c));
    } catch {
      setConfirm((c) => (c && c.kind === 'enable' ? { ...c, state: 'error' } : c));
    }
  }

  function onSaveMode() {
    if (!modeDirty || !modeDraft) return;
    saveMode.reset();
    if (modeDraft === 'on') void openEnable();
    else if (savedMode === 'on') setConfirm({ kind: 'disable', target: modeDraft });
    else saveMode.mutate(modeDraft);
  }

  const canConfirm = confirm?.kind === 'disable' || (confirm?.kind === 'enable' && confirm.state === 'ready');
  const autoLine =
    s?.autoPromotion === undefined
      ? null
      : s.mode === 'shadow' && s.autoPromotion === 'pending'
        ? t('auto.shadowPending', { runs: s.shadowRuns })
        : s.mode === 'shadow' && s.autoPromotion === 'disabled'
          ? t('auto.shadowDisabled')
          : s.mode === 'off'
            ? t('auto.off')
            : s.mode === 'on' && s.autoPromotion === 'done'
              ? t('auto.onDone')
              : null;
  const lastRun = s?.lastRunAt
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(s.lastRunAt))
    : null;

  return (
    <section
      ref={sectionRef}
      className="flex scroll-mt-24 flex-col gap-3"
      data-testid="price-evidence-section"
      id="precios-evidencia"
    >
      <h2 className="text-h2 font-semibold">{t('title')}</h2>
      <PriceEvidenceFailureNotice />
      <p className="text-sm text-muted">{t('note')}</p>
      <div className="flex flex-col gap-5 rounded-lg border border-primary/40 bg-surface p-4">
        {/* El informe espera a los ajustes para no pintarse antes que el selector; el selector no espera al informe. */}
        <QueryState
          isLoading={current.isLoading || settings.isLoading}
          isError={current.isError}
          error={current.error}
          onRetry={() => current.refetch()}
          errorTitle={t('loadError.report')}
        >
          {s && (
            <div className="flex flex-col gap-1 text-sm" data-testid="price-evidence-status">
              <p data-testid="price-evidence-current">{t('current', { mode: t(`mode.${s.mode}.label`) })}</p>
              <p data-testid="price-evidence-lastrun">{lastRun ? t('lastRun', { when: lastRun }) : t('neverRun')}</p>
              {s.mode !== 'off' && (
                <p data-testid="price-evidence-would-change">
                  {t(s.mode === 'on' ? 'changedOn' : 'wouldChangeShadow', {
                    count: s.wouldChange,
                  })}
                </p>
              )}
              {autoLine && (
                <p className="text-muted" data-testid="price-evidence-auto">
                  {autoLine}
                </p>
              )}
              <ul className="mt-1 flex flex-col gap-0.5" data-testid="price-evidence-counts">
                {COUNT_KEYS.map((k) => (
                  <li key={k} data-testid={`price-evidence-count-${k}`}>
                    {t(`counts.${k}`, { count: s.counts[k] })}
                  </li>
                ))}
              </ul>
              {s.fuseTripped && (
                <div data-testid="price-evidence-fuse">
                  <Banner variant="warning" role="status">
                    {t('fuse')}
                  </Banner>
                </div>
              )}
            </div>
          )}
        </QueryState>

        <QueryState
          isLoading={settings.isLoading}
          isError={settings.isError || (settings.isSuccess && !savedMode)}
          error={settings.error}
          onRetry={() => settings.refetch()}
          errorTitle={t('loadError.mode')}
        >
          <div className="flex flex-col gap-5">
            <fieldset className="flex flex-col gap-2">
              <legend className="eyebrow mb-1">{t('legend')}</legend>
              {s?.autoPromotion === 'pending' && (
                <p className="text-sm text-muted" data-testid="price-evidence-auto-warning">
                  {t('auto.pendingWarning')}
                </p>
              )}
              {MODES.map((m) => (
                <label
                  key={m}
                  className={cn(
                    'flex min-h-[44px] cursor-pointer items-start gap-3 border border-border px-3 py-2 focus-within:shadow-focus',
                    modeValue === m && 'border-text',
                  )}
                >
                  <input
                    type="radio"
                    name="price-evidence-mode"
                    value={m}
                    checked={modeValue === m}
                    onChange={() => setModeDraft(m)}
                    className="mt-1"
                    data-testid={`price-evidence-mode-${m}`}
                  />
                  <span className="flex flex-col">
                    <span className="text-sm font-medium">{t(`mode.${m}.label`)}</span>
                    <span className="text-sm text-muted">{t(`mode.${m}.help`)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="flex items-center gap-3">
              <Button disabled={!modeDirty} loading={saveMode.isPending} onClick={onSaveMode} data-testid="price-evidence-mode-save">
                {t('save')}
              </Button>
              {modeDirty && (
                <Button variant="ghost" onClick={() => setModeDraft(null)}>
                  {tc('cancel')}
                </Button>
              )}
            </div>
            {saveMode.isSuccess && (
              <Banner variant="success" role="status">
                {t('saved')}
              </Banner>
            )}
            {saveMode.isError && (
              <div data-testid="price-evidence-mode-error">
                <Banner variant="danger" role="alert">
                  {getError(saveMode.error)}
                </Banner>
              </div>
            )}
          </div>
        </QueryState>

        {s && !current.isError && (
          <>
            <fieldset className="flex flex-col gap-2">
              <legend className="eyebrow mb-1">{t('policy.legend')}</legend>
              <p className="text-sm text-muted">{t('policy.note')}</p>
              {POLICIES.map((p) => (
                <label
                  key={p}
                  className={cn(
                    'flex min-h-[44px] cursor-pointer items-start gap-3 border border-border px-3 py-2 focus-within:shadow-focus',
                    policyValue === p && 'border-text',
                  )}
                >
                  <input
                    type="radio"
                    name="price-evidence-policy"
                    value={p}
                    checked={policyValue === p}
                    onChange={() => setPolicyDraft(p)}
                    className="mt-1"
                    data-testid={`price-evidence-policy-${p}`}
                  />
                  <span className="flex flex-col">
                    <span className="text-sm font-medium">{t(`policy.${p}.label`)}</span>
                    <span className="text-sm text-muted">{t(`policy.${p}.risk`)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="flex items-center gap-3">
              <Button
                disabled={!policyDirty}
                loading={savePolicy.isPending}
                onClick={() => {
                  if (!policyDirty || !policyDraft) return;
                  savePolicy.reset();
                  savePolicy.mutate(policyDraft);
                }}
                data-testid="price-evidence-policy-save"
              >
                {t('policy.save')}
              </Button>
              {policyDirty && (
                <Button variant="ghost" onClick={() => setPolicyDraft(null)}>
                  {tc('cancel')}
                </Button>
              )}
            </div>
            {savePolicy.isSuccess && (
              <Banner variant="success" role="status">
                {t('policy.saved')}
              </Banner>
            )}
            {savePolicy.isError && (
              <div data-testid="price-evidence-policy-error">
                <Banner variant="danger" role="alert">
                  {getError(savePolicy.error)}
                </Banner>
              </div>
            )}
          </>
        )}
      </div>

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
              loading={saveMode.isPending}
              onClick={() => confirm && saveMode.mutate(confirm.kind === 'enable' ? 'on' : confirm.target)}
              data-testid="price-evidence-confirm"
            >
              {confirm?.kind === 'disable' ? t('disable.confirm') : t('enable.confirm')}
            </Button>
          </>
        }
      >
        {confirm?.kind === 'disable' && (
          <p className="text-sm" data-testid="price-evidence-disable-note">
            {t('disable.body')}
          </p>
        )}
        {confirm?.kind === 'enable' && (
          <div className="flex flex-col gap-2 text-sm" data-testid="price-evidence-enable-body">
            {confirm.state === 'loading' && <p className="text-muted">{tc('loading')}</p>}
            {confirm.state === 'error' && (
              <Banner variant="danger" role="alert">
                {t('enable.countError')}
              </Banner>
            )}
            {confirm.state === 'ready' && confirm.status && (
              <>
                <p data-testid="price-evidence-enable-count">
                  {confirm.status.wouldChange === 0 ? t('enable.none') : t('enable.count', { count: confirm.status.wouldChange })}
                </p>
                <p className="text-muted">{t('enable.note')}</p>
              </>
            )}
          </div>
        )}
      </Modal>
    </section>
  );
}
