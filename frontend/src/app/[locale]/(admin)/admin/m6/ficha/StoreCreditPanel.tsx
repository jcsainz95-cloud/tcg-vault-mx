'use client';

/**
 * §CREDITO-TIENDA §6 · ficha del cliente: saldo, movimientos (con motivo y quién) y ajuste manual del súper-admin.
 * `clientRequestId` nace con cada apertura del diálogo: un reintento del mismo ajuste no duplica el movimiento.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { adjustStoreCredit, getUserStoreCredit } from '@/lib/api/store-credit';
import type { AppLocale } from '@/i18n/routing';
import { formatDate, formatMoneyCents } from '@/lib/format';
import { pesosToCentsOrNull } from '@/lib/money-input';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { Banner } from '@/components/ui/Banner';
import { Skeleton } from '@/components/ui/Skeleton';
import { QueryState } from '@/components/ui/QueryState';
import { useStoreCreditError } from '@/components/domain/store-credit/useStoreCreditError';
import { EntryAmount } from '@/components/domain/account/StoreCreditSection';

export function useUserStoreCredit(userId: string) {
  return useQuery({ queryKey: ['admin-user-store-credit', userId], queryFn: () => getUserStoreCredit(userId), retry: false });
}

export function StoreCreditPanel({ userId, isSuperAdmin }: { userId: string; isSuperAdmin: boolean }) {
  const t = useTranslations('storeCredit.admin.ficha');
  const tKind = useTranslations('storeCredit.account.kind');
  const locale = useLocale() as AppLocale;
  const query = useUserStoreCredit(userId);
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const data = query.data;

  return (
    <QueryState
      isLoading={query.isLoading}
      isError={query.isError}
      error={query.error}
      onRetry={() => query.refetch()}
      loading={<Skeleton className="h-16 w-full" />}
    >
      {data && (
        <div className="flex flex-col gap-3" data-testid="ficha-store-credit">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs text-muted">{t('balance')}</p>
              <p className="tabular font-serif text-2xl text-text" data-testid="ficha-credit-balance">
                {formatMoneyCents(data.balanceCents, locale)}
              </p>
              {data.reservedCents > 0 && (
                <p className="text-xs text-muted">
                  {t('reserved')}: <span className="tabular font-mono">{formatMoneyCents(data.reservedCents, locale)}</span>
                </p>
              )}
            </div>
            {isSuperAdmin && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setDone(false);
                  setOpen(true);
                }}
              >
                {t('adjustCta')}
              </Button>
            )}
          </div>
          {data.frozen && <Banner variant="warning">{t('frozen')}</Banner>}
          {done && (
            <Banner variant="success" role="status">
              {t('done')}
            </Banner>
          )}
          {data.data.length === 0 ? (
            <p className="text-sm text-muted">{t('empty')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.data.map((e) => (
                <li key={e.id} className="flex items-baseline justify-between gap-4 py-2">
                  <span className="min-w-0 text-sm text-text">
                    {e.kind === 'abono' ? t('kindAbono') : tKind(e.kind)}
                    <span className="block text-xs text-muted">
                      {formatDate(e.createdAt, locale)} · {e.actor ? t('by', { name: e.actor.name ?? e.actor.userId }) : t('system')}
                      {e.orderNumber ? ` · ${e.orderNumber}` : ''}
                    </span>
                    {e.reason && <span className="block text-xs text-text [overflow-wrap:anywhere]">{e.reason}</span>}
                  </span>
                  <EntryAmount cents={e.amountCents} />
                </li>
              ))}
            </ul>
          )}
          {open && (
            <AdjustDialog
              userId={userId}
              onClose={() => setOpen(false)}
              onDone={() => {
                setOpen(false);
                setDone(true);
              }}
            />
          )}
        </div>
      )}
    </QueryState>
  );
}

function AdjustDialog({ userId, onClose, onDone }: { userId: string; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('storeCredit.admin.ficha');
  const tc = useTranslations('common');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const getError = useStoreCreditError('operator');
  const [clientRequestId] = useState(() => crypto.randomUUID());
  const [sign, setSign] = useState<1 | -1>(1);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const cents = pesosToCentsOrNull(amount);
  const amountOk = cents != null && cents > 0;
  const reasonOk = reason.trim().length >= 3 && reason.trim().length <= 500;

  const save = useMutation({
    mutationFn: () => adjustStoreCredit(userId, { amountCents: sign * (cents as number), reason: reason.trim(), clientRequestId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-user-store-credit', userId] });
      void qc.invalidateQueries({ queryKey: ['store-credit-summary'] });
      onDone();
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={t('adjustTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button
            variant={sign < 0 ? 'destructive' : 'primary'}
            disabled={!amountOk || !reasonOk}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {t(sign < 0 ? 'confirmSubtract' : 'confirmAdd', { amount: amountOk ? formatMoneyCents(cents, locale) : '—' })}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <fieldset>
          <legend className="text-sm font-medium text-text">{t('direction')}</legend>
          <div className="mt-1 flex gap-6">
            {([1, -1] as const).map((v) => (
              <label key={v} className="flex min-h-[44px] items-center gap-2 text-sm text-text">
                <input type="radio" name="credit-sign" checked={sign === v} onChange={() => setSign(v)} className="h-5 w-5 accent-[var(--color-primary)]" />
                {t(v > 0 ? 'add' : 'subtract')}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <Input label={t('amount')} type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          {amount !== '' && !amountOk && <p className="mt-1 text-xs text-accent">{t('amountInvalid')}</p>}
        </div>
        <div>
          <Textarea label={t('reason')} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          <p className="mt-1 text-xs text-muted">{t('reasonHelp')}</p>
        </div>
        {save.isError && (
          <Banner variant="danger" role="alert">
            {getError(save.error)}
          </Banner>
        )}
      </div>
    </Modal>
  );
}
