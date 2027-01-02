'use client';

/**
 * §CREDITO-TIENDA (contrato §3/§6) · panel: lo que eligió el vendedor (se ve, no se cambia) y «Aprobar y abonar
 * crédito» (`pay-credit`, súper-admin). Sin CLABE ni referencia; `expectedNetCents` = la cifra mostrada.
 */
import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { payCreditSellRequest } from '@/lib/api/store-credit';
import { ApiClientError } from '@/lib/api-client';
import type { AdminBuylistDTO } from '@/types/contract';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Banner } from '@/components/ui/Banner';
import { useStoreCreditError } from '@/components/domain/store-credit/useStoreCreditError';

/** La solicitud se paga en crédito (elección guardada en el servidor). */
export const paysInCredit = (r: Pick<AdminBuylistDTO, 'payoutMethod'>) => r.payoutMethod === 'store_credit';

/** «Eligió: …». Solo cuando hay algo que elegir (oferta con crédito) o ya se eligió crédito. */
export function PayoutMethodTag({ req }: { req: Pick<AdminBuylistDTO, 'payoutMethod' | 'storeCredit'> }) {
  if (!req.payoutMethod || (!req.storeCredit && !paysInCredit(req))) return null;
  return <Tag method={req.payoutMethod} />;
}

function Tag({ method }: { method: string }) {
  const t = useTranslations('storeCredit.admin');
  return (
    <span
      data-testid="payout-method-tag"
      className={method === 'store_credit' ? 'w-fit border border-accent px-2 py-0.5 text-xs text-accent' : 'w-fit border border-border-strong px-2 py-0.5 text-xs text-text'}
    >
      {t('method', { method })}
    </span>
  );
}

/**
 * SC-1: revelar la CLABE fija el pago por transferencia. Solo hay algo que avisar mientras el vendedor aún puede elegir
 * crédito (`canChoose` del servidor) y no lo ha elegido.
 */
export const revealLocksCash = (r: Pick<AdminBuylistDTO, 'payoutMethod' | 'storeCredit'>) =>
  !paysInCredit(r) && r.storeCredit?.canChoose === true;

export function CreditPaidReceipt({ req }: { req: AdminBuylistDTO }) {
  const t = useTranslations('storeCredit.admin');
  const locale = useLocale() as AppLocale;
  return (
    <section
      aria-label={t('receiptTitle')}
      data-testid={`pay-receipt-${req.id}`}
      className="flex flex-wrap items-end gap-x-8 gap-y-2 border border-border-strong bg-surface-2 px-4 py-3"
    >
      <div className="w-full font-mono text-[11px] uppercase tracking-[0.1em] text-muted">{t('receiptTitle')}</div>
      {req.storeCredit && (
        <div>
          <p className="text-xs text-muted">{t('receiptAmount')}</p>
          <p className="tabular font-mono text-sm" data-testid="receipt-credit">
            {formatMoneyCents(req.storeCredit.netCents, locale)}
          </p>
        </div>
      )}
    </section>
  );
}

export interface CreditPayModalProps {
  /** `null` ⇒ cerrado. */
  req: AdminBuylistDTO | null;
  onClose: () => void;
  onPaid: (requestId: string, netCents: number) => void;
  onStale: () => void;
}

export function CreditPayModal({ req, onClose, onPaid, onStale }: CreditPayModalProps) {
  const t = useTranslations('storeCredit.admin');
  const tc = useTranslations('common');
  const locale = useLocale() as AppLocale;
  const getError = useStoreCreditError('operator');
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState<{ previous: number; current: number } | null>(null);
  const id = req?.id ?? null;
  useEffect(() => {
    setError(null);
    setChanged(null);
  }, [id]);

  const credit = req?.storeCredit ?? null;
  // Igual que en SPEI: el monto del 409 manda hasta que la recarga trae el nuevo; lo mostrado = lo que se reenvía.
  const net = changed && credit?.netCents === changed.previous ? changed.current : (credit?.netCents ?? null);

  const pay = useMutation({
    mutationFn: (vars: { rid: string; net: number }) => payCreditSellRequest(vars.rid, vars.net),
    onSuccess: (_d, vars) => onPaid(vars.rid, vars.net),
    onError: (e, vars) => {
      if (e instanceof ApiClientError && e.code === 'PAYOUT_CHANGED') {
        const current = Number(e.details?.currentNetCents);
        if (Number.isFinite(current)) {
          setChanged({ previous: vars.net, current });
          setError(null);
          onStale();
          return;
        }
      }
      if (e instanceof ApiClientError && e.code === 'PAYOUT_METHOD_MISMATCH') {
        setError(t('modal.methodChanged'));
        onStale();
        return;
      }
      setError(getError(e));
    },
  });
  const blocked = !req || !paysInCredit(req);

  return (
    <Modal
      open={!!req}
      onClose={onClose}
      title={t('payCredit')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button
            variant="accent"
            disabled={blocked || net == null || pay.isPending}
            loading={pay.isPending}
            onClick={() => req && net != null && pay.mutate({ rid: req.id, net })}
            data-testid="credit-pay-confirm"
          >
            {t('modal.confirm', { amount: net != null ? formatMoneyCents(net, locale) : '—' })}
          </Button>
        </>
      }
    >
      {req && (
        <div className="flex flex-col gap-4" data-testid="credit-pay-modal">
          <p className="text-sm text-muted">{t('modal.subtitle', { id: req.id, seller: req.seller?.name ?? req.userId })}</p>
          {credit && net != null && (
            <div className="bg-ink px-5 py-4 text-on-ink">
              <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-on-ink-muted">
                {req.payout?.isFinal === false ? t('creditNetEstimated') : t('creditNet')}
              </p>
              <p className="tabular font-serif text-[40px] leading-tight" data-testid="credit-pay-net">
                {formatMoneyCents(net, locale)}
              </p>
              <p className="text-xs text-on-ink-muted">{t('bonus', { pct: credit.bonusPct })}</p>
            </div>
          )}
          {!blocked && <p className="text-sm text-text">{t('modal.note')}</p>}
          {changed && (
            <Banner variant="warning" role="alert">
              {t('modal.changed', { previous: formatMoneyCents(changed.previous, locale), current: formatMoneyCents(changed.current, locale) })}
            </Banner>
          )}
          {error && (
            <Banner variant="danger" role="alert" title={tc('errorTitle')}>
              {error}
            </Banner>
          )}
        </div>
      )}
    </Modal>
  );
}
