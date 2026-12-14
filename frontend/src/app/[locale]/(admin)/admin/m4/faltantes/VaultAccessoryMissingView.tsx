'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getVaultAccessoryMissing, refundMissingVaultAccessoryLine } from '@/lib/api/vault-accessories';
import { refundOutcome } from '@/lib/vault-accessory-refund';
import { asApiError } from '@/lib/api-client';
import { useRole } from '@/lib/role';
import { formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import type { VaultAccessoryMissingRowDTO, VaultAccessoryRefundState } from '@/types/contract';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { QueryState } from '@/components/ui/QueryState';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { AccessoryPhoto } from '@/components/domain/accessories/AccessoryPhoto';

const STATES: VaultAccessoryRefundState[] = ['offered', 'refunded', 'closed'];
const PAGE_SIZE = 20;

/**
 * §2.6d (BWA-36) «Faltantes por reembolsar»: accesorios que faltaron en un retiro, en CUALQUIER estado del retiro
 * (`GET /admin/vault-accessory-missing`). Lo ve el staff; el botón es solo de súper-admin. ⛔ El monto lo manda el servidor.
 */
export function VaultAccessoryMissingView() {
  const t = useTranslations('admin.vaccMissing');
  const tModules = useTranslations('admin.modules');
  const locale = useLocale() as AppLocale;
  const { isSuperAdmin } = useRole();
  const qc = useQueryClient();
  const [state, setState] = useState<VaultAccessoryRefundState>('offered');
  const [page, setPage] = useState(1);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['vault-accessory-missing', state, page],
    queryFn: () => getVaultAccessoryMissing({ state, page, pageSize: PAGE_SIZE }),
  });

  const refund = useMutation({
    mutationFn: (r: VaultAccessoryMissingRowDTO) => refundMissingVaultAccessoryLine(r.shipmentId, r.lineId, r.refundCents),
    onMutate: (r) => {
      setBusy(r.lineId);
      setNotes((n) => ({ ...n, [r.lineId]: '' }));
    },
    onSuccess: (res, r) => {
      const out = refundOutcome(res, r.refundCents);
      if (out.state !== 'refunded') setNotes((n) => ({ ...n, [r.lineId]: t('failed') }));
      void qc.invalidateQueries({ queryKey: ['vault-accessory-missing'] });
    },
    onError: (e, r) => {
      const err = asApiError(e);
      let msg = t('error');
      if (err?.status === 409 && err.code === 'REFUND_PREVIEW_STALE') msg = t('stale');
      else if (err?.status === 409 && err.code === 'REFUND_NOT_OFFERED') msg = t('notOffered');
      else if (err?.status === 409 && err.code === 'REFUND_ALREADY_COVERED') msg = t('alreadyCovered');
      else if (err?.status === 403) msg = t('forbidden');
      setNotes((n) => ({ ...n, [r.lineId]: msg }));
      void qc.invalidateQueries({ queryKey: ['vault-accessory-missing'] });
    },
    onSettled: () => setBusy(null),
  });

  const total = query.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="gutter py-8">
      <h1 className="font-serif text-3xl text-text">{tModules('vaccMissing')}</h1>
      <p className="mt-2 max-w-prose text-sm text-muted">{t('hint')}</p>
      <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label={t('filter')}>
        {STATES.map((s) => (
          <Button
            key={s}
            size="sm"
            variant={s === state ? 'primary' : 'secondary'}
            className="min-h-[44px]"
            aria-pressed={s === state}
            onClick={() => {
              setState(s);
              setPage(1);
            }}
          >
            {t(`state.${s}`)}
          </Button>
        ))}
      </div>
      <QueryState isLoading={query.isLoading} isError={query.isError} error={query.error} onRetry={() => query.refetch()}>
        {query.data && query.data.data.length === 0 && <EmptyState title={t('empty')} />}
        {query.data && query.data.data.length > 0 && (
          <ul className="mt-5 border-t border-border" data-testid="vacc-missing-list">
            {query.data.data.map((r) => (
              <li key={r.lineId} className="flex flex-wrap items-center gap-4 border-b border-border py-4" data-testid={`vacc-missing-${r.lineId}`}>
                {r.photo ? (
                  <AccessoryPhoto src={r.photo.thumbUrl} alt="" fallbackText={r.accessoryName} className="h-12 w-12" />
                ) : null}
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] text-text">
                    {r.accessoryName} · {t('missingQty', { n: r.missingQty })}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted">
                    <span>{r.shipmentFolio}</span>
                    <StatusBadge domain="shipment" value={r.shipmentStatus} />
                    <span>
                      {r.customer.fullName ? `${r.customer.fullName} · ${r.customer.email}` : r.customer.email}
                    </span>
                  </p>
                  {r.lastAttemptFailed && r.state === 'offered' && (
                    <p className="mt-1 text-sm text-text">{t('failed')}</p>
                  )}
                  {notes[r.lineId] && (
                    <p role="alert" className="mt-1 text-sm text-text">
                      {notes[r.lineId]}
                    </p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className="tabular font-mono text-sm text-text">{formatMoneyCents(r.refundCents, locale)}</span>
                  {r.state === 'offered' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="min-h-[44px]"
                      loading={busy === r.lineId}
                      disabled={!isSuperAdmin || busy !== null}
                      onClick={() => refund.mutate(r)}
                    >
                      {t('refundCta', { amount: formatMoneyCents(r.refundCents, locale) })}
                    </Button>
                  )}
                  {r.state === 'offered' && !isSuperAdmin && <p className="text-xs text-muted">{t('operatorOnly')}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      {total > PAGE_SIZE && (
        <nav className="mt-4 flex items-center gap-3" aria-label={t('pager')}>
          <Button size="sm" variant="secondary" className="min-h-[44px]" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            {t('prev')}
          </Button>
          <span className="font-mono text-xs text-muted">{t('pageOf', { page, pages })}</span>
          <Button size="sm" variant="secondary" className="min-h-[44px]" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            {t('next')}
          </Button>
        </nav>
      )}
    </div>
  );
}
