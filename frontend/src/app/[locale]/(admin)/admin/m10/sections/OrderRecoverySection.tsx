'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { getSettings, updateSettings } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Banner } from '@/components/ui/Banner';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';

/**
 * §PEDIDOS-FALLIDOS §6 (PF-14): `order_recovery_email_enabled` (default ON si el servidor no manda la clave). Es un
 * atajo opcional de apagado; ningún flujo depende de que el dueño lo toque. Mismo patrón que `ShipV3Section`
 * (`role="switch"`), sin confirmación: apagar y encender son reversibles y no mueven dinero.
 */
export function OrderRecoverySection() {
  const t = useTranslations('admin.m10.orderRecovery');
  const qc = useQueryClient();
  const getError = useErrorMessage('operator');
  const settings = useQuery({ queryKey: ['admin-settings'], queryFn: getSettings });
  const raw = settings.data?.orderRecoveryEmailEnabled;
  const on = raw === undefined || raw === true || raw === 'on';
  const save = useMutation({
    mutationFn: (next: boolean) => updateSettings({ orderRecoveryEmailEnabled: next ? 'on' : 'off' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin-settings'] }),
  });
  return (
    <section id="pedidos" className="flex scroll-mt-24 flex-col gap-3" data-testid="m10-order-recovery">
      <h2 className="text-h2 font-semibold">{t('title')}</h2>
      <QueryState isLoading={settings.isLoading} isError={settings.isError} error={settings.error} onRetry={() => settings.refetch()}>
        {settings.data && (
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
            {save.isError && (
              <Banner variant="danger" role="alert">
                {getError(save.error)}
              </Banner>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-1">
                <p id="order-recovery-label" className="text-sm font-medium">
                  {t('switchLabel')}
                </p>
                <p className="text-xs text-muted">{t('switchHelp')}</p>
                <p className="text-xs" data-testid="order-recovery-state">
                  {on ? t('stateOn') : t('stateOff')}
                </p>
              </div>
              <Button
                role="switch"
                aria-checked={on}
                aria-labelledby="order-recovery-label"
                variant={on ? 'secondary' : 'primary'}
                loading={save.isPending}
                onClick={() => save.mutate(!on)}
                data-testid="order-recovery-toggle"
              >
                {on ? t('turnOff') : t('turnOn')}
              </Button>
            </div>
          </div>
        )}
      </QueryState>
    </section>
  );
}
