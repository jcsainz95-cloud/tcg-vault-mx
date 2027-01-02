'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Save } from 'lucide-react';
import { getSettings, updateSettings } from '@/lib/api';
import { useRole } from '@/lib/role';
import type { SettingsDTO, StoreCreditScope } from '@/types/contract';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Banner } from '@/components/ui/Banner';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';

/** Claves que edita esta sección (cada dial en UN solo bloque de M10). */
export const STORE_CREDIT_DIAL_KEYS = ['storeCreditEnabled', 'storeCreditBonusPct', 'storeCreditScope'] as const satisfies readonly (keyof SettingsDTO)[];

const SCOPES: StoreCreditScope[] = ['raw', 'graded', 'sealed', 'accessory'];

/** §5: entero en `[0, 50]`. Lo demás no viaja. */
export function parseStoreCreditPct(raw: string): number | null {
  const v = raw.trim();
  if (!/^\d+$/.test(v)) return null;
  const n = Number(v);
  return n <= 50 ? n : null;
}

/** 💰 §CREDITO-TIENDA §5 (M10): interruptor, porcentaje y alcance. Solo súper-admin; `PUT /admin/settings` parcial. */
export function StoreCreditSection() {
  const { isSuperAdmin } = useRole();
  if (!isSuperAdmin) return null;
  return <Body />;
}

interface Draft {
  enabled: boolean;
  pct: string;
  scope: StoreCreditScope[];
}

function Body() {
  const t = useTranslations('storeCredit.admin.settings');
  const tType = useTranslations('storeCredit.checkout.type');
  const tc = useTranslations('common');
  const qc = useQueryClient();
  const getError = useErrorMessage('operator');
  const settings = useQuery({ queryKey: ['admin-settings'], queryFn: getSettings });
  const [draft, setDraft] = useState<Draft | null>(null);

  const s = settings.data;
  const available = !!s && s.storeCreditEnabled !== undefined;
  const saved: Draft = {
    enabled: s?.storeCreditEnabled === 'on',
    pct: String(s?.storeCreditBonusPct ?? ''),
    scope: s?.storeCreditScope ?? [],
  };
  const value = draft ?? saved;
  const pct = parseStoreCreditPct(value.pct);
  const patch: Partial<SettingsDTO> = {};
  if (value.enabled !== saved.enabled) patch.storeCreditEnabled = value.enabled ? 'on' : 'off';
  if (pct !== null && value.pct !== saved.pct) patch.storeCreditBonusPct = pct;
  if (value.scope.join() !== saved.scope.join()) patch.storeCreditScope = value.scope;
  const dirty = Object.keys(patch).length > 0;

  const save = useMutation({
    mutationFn: () => updateSettings(patch),
    onSuccess: () => {
      setDraft(null);
      void qc.invalidateQueries({ queryKey: ['admin-settings'] });
      void qc.invalidateQueries({ queryKey: ['audit-log'] });
    },
  });
  const edit = (next: Partial<Draft>) => {
    save.reset();
    setDraft({ ...value, ...next });
  };

  return (
    <section id="credito-tienda" className="flex scroll-mt-24 flex-col gap-3" aria-labelledby="m10-store-credit-title" data-testid="m10-store-credit">
      <h2 id="m10-store-credit-title" className="text-h2 font-semibold">
        {t('title')}
      </h2>
      <p className="max-w-[70ch] text-sm text-muted">{t('subtitle')}</p>
      <QueryState isLoading={settings.isLoading} isError={settings.isError} error={settings.error} onRetry={() => settings.refetch()}>
        {s && !available && <p className="text-sm text-muted">{t('unavailable')}</p>}
        {s && available && (
          <div className="flex flex-col gap-4 border border-border bg-surface p-4">
            <Banner variant="warning">{t('accountant')}</Banner>
            <label className="flex min-h-[44px] items-center gap-3 text-sm font-medium text-text">
              <input
                type="checkbox"
                role="switch"
                checked={value.enabled}
                onChange={(e) => edit({ enabled: e.target.checked })}
                className="h-5 w-5 accent-[var(--color-primary)]"
              />
              {t('enabled')}
            </label>
            <p className="text-xs text-muted">{t('enabledHelp')}</p>
            <div className="flex w-56 flex-col gap-1">
              <Input
                label={t('pct')}
                type="text"
                inputMode="numeric"
                suffix="%"
                value={value.pct}
                onChange={(e) => edit({ pct: e.target.value })}
                aria-invalid={pct === null || undefined}
              />
              <p className={pct === null ? 'text-xs text-accent' : 'text-xs text-muted'}>{pct === null ? t('pctInvalid') : t('pctHelp')}</p>
            </div>
            <fieldset>
              <legend className="text-sm font-medium text-text">{t('scope')}</legend>
              <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
                {SCOPES.map((k) => (
                  <label key={k} className="flex min-h-[44px] items-center gap-2 text-sm text-text">
                    <input
                      type="checkbox"
                      checked={value.scope.includes(k)}
                      onChange={(e) =>
                        edit({ scope: SCOPES.filter((x) => (x === k ? e.target.checked : value.scope.includes(x))) })
                      }
                      className="h-5 w-5 accent-[var(--color-primary)]"
                    />
                    {tType(k)}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted">{t('scopeHelp')}</p>
            </fieldset>
            <div className="flex items-center gap-3">
              <Button disabled={!dirty || pct === null} loading={save.isPending} onClick={() => save.mutate()} data-testid="m10-store-credit-save">
                <Save size={18} /> {t('save')}
              </Button>
              {draft && dirty && (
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
    </section>
  );
}
