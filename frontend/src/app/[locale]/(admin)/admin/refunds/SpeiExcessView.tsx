'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { SuperAdminOnly } from '@/components/domain/SuperAdminOnly';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { EmptyState } from '@/components/ui/EmptyState';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { ApiClientError } from '@/lib/api-client';
import { formatDateTimeMx, formatMoneyCents } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { AppLocale } from '@/i18n/routing';
import {
  isSpeiExcessOld,
  listSpeiExcesses,
  resolveSpeiExcess,
  returnSpeiExcess,
  type SpeiExcessReason,
  type SpeiExcessRow,
  type SpeiExcessStatus,
  type SpeiExcessStatusFilter,
} from '@/lib/api/spei-excess';

const STATUSES: SpeiExcessStatus[] = ['open', 'resolved', 'returned', 'transferred'];
const REASONS: SpeiExcessReason[] = ['excess', 'partial_expired', 'late', 'orphan'];
export const SPEI_EXCESS_KEY = ['admin-spei-excesses'] as const;

/**
 * «Saldos a favor SPEI» (cubeta `?tab=saldos` de `/admin/refunds`; docs/API_CONTRACT_SPEI_EXCEDENTE.md §3/§3b, SPEI-31..34).
 * Nada sale solo: «Devolver» lo pulsa el súper-admin y pide confirmación con el monto exacto que manda el servidor.
 * Aviso de antigüedad: Stripe podría pasar el saldo a la cuenta del negocio a los ~75-90 días (NO VERIFICADO);
 * las filas abiertas con más de 60 días se resaltan.
 */
export function SpeiExcessView() {
  return (
    <SuperAdminOnly>
      <SpeiExcessPanel />
    </SuperAdminOnly>
  );
}

function SpeiExcessPanel() {
  const t = useTranslations('admin.refundsPage.saldos');
  const locale = useLocale() as AppLocale;
  const getError = useErrorMessage('operator');
  const qc = useQueryClient();
  const [status, setStatus] = useState<SpeiExcessStatusFilter>('open');
  const [reason, setReason] = useState<'' | SpeiExcessReason>('');
  const [page, setPage] = useState(1);
  const [confirm, setConfirm] = useState<SpeiExcessRow | null>(null);
  const [resolveRow, setResolveRow] = useState<SpeiExcessRow | null>(null);
  const [note, setNote] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: [...SPEI_EXCESS_KEY, status, reason, page],
    queryFn: () => listSpeiExcesses({ status, reason, page }),
  });

  const returnMutation = useMutation({
    mutationFn: (id: string) => returnSpeiExcess(id),
    onSuccess: (res) => {
      setConfirm(null);
      setError(null);
      setDone(res.status === 'quarantine' ? t('returnQuarantine') : t('returnDone', { amount: formatMoneyCents(res.amountCents, locale) }));
      void qc.invalidateQueries({ queryKey: SPEI_EXCESS_KEY });
    },
    onError: (e) => {
      setConfirm(null);
      setDone(null);
      const code = e instanceof ApiClientError ? e.code : '';
      setError(code && t.has(`errors.${code}`) ? t(`errors.${code}`) : getError(e));
      void qc.invalidateQueries({ queryKey: SPEI_EXCESS_KEY });
    },
  });

  const resolveMutation = useMutation({
    mutationFn: (v: { id: string; note: string }) => resolveSpeiExcess(v.id, v.note),
    onSuccess: () => {
      setResolveRow(null);
      setNote('');
      setError(null);
      setDone(t('resolveDone'));
      void qc.invalidateQueries({ queryKey: SPEI_EXCESS_KEY });
    },
    onError: (e) => {
      setResolveRow(null);
      setDone(null);
      const code = e instanceof ApiClientError ? e.code : '';
      setError(code && t.has(`errors.${code}`) ? t(`errors.${code}`) : getError(e));
      void qc.invalidateQueries({ queryKey: SPEI_EXCESS_KEY });
    },
  });
  const noteOk = note.trim().length >= 3 && note.trim().length <= 500;

  const data = list.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="flex flex-col gap-4" data-testid="spei-excess-panel">
      <div className="flex flex-col gap-1">
        <h2 className="text-h2 font-semibold">{t('title')}</h2>
        <p className="text-sm text-muted">{t('hint')}</p>
      </div>

      <Banner variant="warning">
        <p className="text-sm text-text" data-testid="spei-excess-age-warning">{t('ageWarn')}</p>
      </Banner>

      {data && (
        <p className="tabular font-mono text-sm text-text" data-testid="spei-excess-open-total">
          {t('openTotal', { count: data.open.count, amount: formatMoneyCents(data.open.cents, locale) })}
        </p>
      )}

      {done && (
        <Banner variant="success" role="status" dismissible>
          <p className="text-sm text-text" data-testid="spei-excess-done">{done}</p>
        </Banner>
      )}
      {error && (
        <Banner variant="danger" role="alert" dismissible>
          <p className="text-sm text-text" data-testid="spei-excess-error">{error}</p>
        </Banner>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <Select
          label={t('filterStatus')}
          className="w-44"
          value={status}
          onChange={(e) => { setStatus(e.target.value as SpeiExcessStatusFilter); setPage(1); }}
          options={[{ value: 'all', label: t('all') }, ...STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) }))]}
        />
        <Select
          label={t('filterReason')}
          className="w-48"
          value={reason}
          onChange={(e) => { setReason(e.target.value as '' | SpeiExcessReason); setPage(1); }}
          options={[{ value: '', label: t('all') }, ...REASONS.map((r) => ({ value: r, label: t(`reason.${r}`) }))]}
        />
      </div>

      <QueryState isLoading={list.isLoading} isError={list.isError} error={list.error} onRetry={() => list.refetch()}>
        {data && data.items.length === 0 ? (
          <EmptyState title={t('empty')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-border font-mono text-[11px] uppercase text-muted">
                  {(['customer', 'order', 'reason', 'amount', 'detected', 'age', 'status', 'actions'] as const).map((c) => (
                    <th key={c} scope="col" className="px-2 py-2 font-normal">{t(`col.${c}`)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data?.items.map((r) => {
                  const old = isSpeiExcessOld(r);
                  return (
                    <tr
                      key={r.id}
                      data-testid={`spei-excess-row-${r.id}`}
                      data-old={old ? 'true' : undefined}
                      className={cn('border-b border-border align-top', old && 'border-l-2 border-l-accent bg-surface-2')}
                    >
                      <td className="px-2 py-3">
                        {r.customer ? (
                          <>
                            <span className="block text-text">{r.customer.name}</span>
                            <span className="block font-mono text-[11px] text-muted">{r.customer.email}</span>
                          </>
                        ) : (
                          <span className="font-mono text-[11px] text-muted">{t('noCustomer', { id: r.stripeCustomerId })}</span>
                        )}
                      </td>
                      <td className="px-2 py-3 font-mono text-[12px]">{r.orderRef ?? t('noOrder')}</td>
                      <td className="px-2 py-3">{t(`reason.${r.reason}`)}</td>
                      <td className="tabular px-2 py-3 font-mono">{formatMoneyCents(r.amountCents, locale)}</td>
                      <td className="px-2 py-3 font-mono text-[12px]">{formatDateTimeMx(r.detectedAt, locale)}</td>
                      <td className="px-2 py-3">
                        <span className="tabular font-mono">{t('ageDays', { days: r.ageDays })}</span>
                        {old && (
                          <span className="mt-1 block font-mono text-[11px] font-medium text-accent" data-testid={`spei-excess-old-${r.id}`}>
                            {t('old')}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-3">
                        {t(`status.${r.status}`)}
                        {r.returnFailed && <span className="mt-1 block text-[11px] text-accent">{t('failed')}</span>}
                      </td>
                      <td className="px-2 py-3">
                        {r.status === 'open' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            data-testid={`spei-excess-return-${r.id}`}
                            onClick={() => { setDone(null); setError(null); setConfirm(r); }}
                          >
                            {t('returnBtn')}
                          </Button>
                        )}
                        {r.status === 'open' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="ml-2"
                            data-testid={`spei-excess-resolve-${r.id}`}
                            onClick={() => { setDone(null); setError(null); setNote(''); setResolveRow(r); }}
                          >
                            {t('resolveBtn')}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {totalPages > 1 && (
              <div className="mt-3 flex items-center gap-3">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>‹</Button>
                <span className="tabular font-mono text-[12px]">{page} / {totalPages}</span>
                <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>›</Button>
              </div>
            )}
          </div>
        )}
      </QueryState>

      <Modal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={t('returnTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>{t('cancel')}</Button>
            <Button
              variant="destructive"
              loading={returnMutation.isPending}
              onClick={() => confirm && returnMutation.mutate(confirm.id)}
            >
              {confirm ? t('returnConfirm', { amount: formatMoneyCents(confirm.amountCents, locale) }) : ''}
            </Button>
          </>
        }
      >
        {confirm && <p className="text-sm text-text" data-testid="spei-excess-confirm-body">{t('returnBody', { amount: formatMoneyCents(confirm.amountCents, locale) })}</p>}
      </Modal>
      <Modal
        open={resolveRow !== null}
        onClose={() => setResolveRow(null)}
        title={t('resolveTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setResolveRow(null)}>{t('cancel')}</Button>
            <Button
              variant="destructive"
              loading={resolveMutation.isPending}
              disabled={!noteOk}
              data-testid="spei-excess-resolve-confirm"
              onClick={() => resolveRow && resolveMutation.mutate({ id: resolveRow.id, note: note.trim() })}
            >
              {t('resolveConfirm')}
            </Button>
          </>
        }
      >
        {resolveRow && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-text" data-testid="spei-excess-resolve-body">{t('resolveBody', { amount: formatMoneyCents(resolveRow.amountCents, locale) })}</p>
            <label className="flex flex-col gap-1 text-sm text-text">
              {t('resolveNote')}
              <textarea
                data-testid="spei-excess-resolve-note"
                className="min-h-[88px] border border-border bg-surface p-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                value={note}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
              />
              <span className="text-[12px] text-muted">{t('resolveNoteHint')}</span>
            </label>
          </div>
        )}
      </Modal>
    </section>
  );
}
