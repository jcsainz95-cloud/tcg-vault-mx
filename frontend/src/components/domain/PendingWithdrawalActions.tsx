'use client';

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { getShipments } from '@/lib/api';
import { cancelMyWithdrawal, isPendingWithdrawal } from '@/lib/api/shipments-cancel';
import { resumeShipmentPayment } from '@/lib/api/shipments-pay';
import { ApiClientError } from '@/lib/api-client';
import { formatDateTimeMx, formatMoneyCents } from '@/lib/format';
import { clearConfirming, markConfirming, useConfirming } from '@/lib/withdrawal-confirming';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useErrorMessage } from '@/components/ui/QueryState';
import { StripePaymentModal } from '@/components/domain/StripePaymentModal';
import type { ShipmentDTO } from '@/types/contract';

/** §RETIRO-PAGO §4: `return_url` absoluta y con idioma del detalle del retiro (al crear y al reanudar). */
export function shipmentReturnUrl(locale: string, shipmentId: string): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}/${locale}/shipments/${encodeURIComponent(shipmentId)}`;
}

export interface PendingWithdrawalActionsProps {
  shipment: Pick<ShipmentDTO, 'id' | 'status' | 'fulfillment' | 'totalCents'>;
  /** Volvió de un método con redirección con `redirect_status=failed`. */
  declined?: boolean;
  className?: string;
}

/**
 * §RETIRO-PAGO §4 — «Pagar envío / Cancelar retiro» de la lista de retiros y del detalle (un solo componente).
 * Se monta en TODO retiro y decide solo si pinta algo: así el aviso de «cancelado» sobrevive al refresco que
 * cambia el estado. El `clientSecret` vive en estado local (⛔ ni storage ni caché de react-query).
 */
export function PendingWithdrawalActions({ shipment, declined, className }: PendingWithdrawalActionsProps) {
  const { id } = shipment;
  const t = useTranslations('shipments.pay');
  const ts = useTranslations('shipments');
  const locale = useLocale() as AppLocale;
  const getError = useErrorMessage();
  const qc = useQueryClient();
  const marked = useConfirming(id);

  const [payment, setPayment] = useState<{ clientSecret: string; totalCents: number } | null>(null);
  const [loading, setLoading] = useState<'pay' | 'cancel' | null>(null);
  const [voucher, setVoucher] = useState<string | null>(null);
  const [askCancel, setAskCancel] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retried, setRetried] = useState(false);
  // Doble clic: el candado es síncrono (el `disabled` llega un render tarde).
  const busy = useRef(false);
  const paying = useRef(false);

  const pending = isPendingWithdrawal(shipment);
  const confirming = pending && marked;

  function refresh() {
    void qc.invalidateQueries({ queryKey: ['shipments'] });
    void qc.invalidateQueries({ queryKey: ['shipment', id] });
    void qc.invalidateQueries({ queryKey: ['holdings'] });
    void qc.invalidateQueries({ queryKey: ['vault-accessories'] });
  }

  function fail(e: unknown) {
    const code = e instanceof ApiClientError ? e.code : '';
    // §1 lleva tope de llamadas: un 429 se lee igual venga con el código que venga.
    const limited = e instanceof ApiClientError && e.status === 429;
    setError(
      limited
        ? getError(new ApiClientError(429, { code: 'RATE_LIMITED', message: '' }))
        : t.has(`errors.${code}`)
          ? t(`errors.${code}`)
          : getError(e),
    );
    refresh();
  }

  async function run(kind: 'pay' | 'cancel', action: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setLoading(kind);
    setError(null);
    try {
      await action();
    } catch (e) {
      fail(e);
    } finally {
      busy.current = false;
      setLoading(null);
    }
  }

  const pay = () =>
    run('pay', async () => {
      setRetried(true);
      const res = await resumeShipmentPayment(id);
      if (res.state === 'processing') {
        markConfirming(id);
        refresh();
      } else if (res.state === 'awaiting_voucher') {
        setVoucher(res.voucherExpiresAt ?? '');
      } else if (res.stripe) {
        clearConfirming(id);
        setPayment({ clientSecret: res.stripe.clientSecret, totalCents: res.totalCents });
      }
    });

  const cancel = () =>
    run('cancel', async () => {
      try {
        await cancelMyWithdrawal(id);
        clearConfirming(id);
        setVoucher(null);
        setCancelled(true);
        refresh();
      } finally {
        setAskCancel(false);
      }
    });

  function closePayment() {
    // Con la confirmación en vuelo no se cierra: el cobro puede estar entrando.
    if (paying.current) return;
    setPayment(null);
    refresh();
  }

  function onConfirmed() {
    paying.current = false;
    setPayment(null);
    markConfirming(id);
    refresh();
  }

  if (!pending && !cancelled && !error) return null;

  return (
    <div className={className} data-testid={`withdrawal-actions-${id}`}>
      {confirming && (
        <p role="status" className="rule-note text-[13px] leading-[1.7] text-text" data-testid={`withdrawal-confirming-${id}`}>
          {t('confirming')}
        </p>
      )}
      {cancelled && (
        <p role="status" className="rule-note text-[13px] leading-[1.7] text-text">{t('cancelled')}</p>
      )}
      {error && (
        <p role="alert" className="mb-3 font-mono text-[12px] leading-[1.6] text-accent">{error}</p>
      )}
      {pending && !confirming && !cancelled && (
        <>
          {declined && !retried && (
            <p role="alert" className="mb-3 font-mono text-[12px] leading-[1.6] text-accent">{t('declined')}</p>
          )}
          {voucher !== null && (
            <p role="status" className="rule-note mb-3 text-[13px] leading-[1.7] text-text">
              {/* «12:00 p.m.» ya trae punto: el de la frase no se duplica. */}
              {voucher
                ? t('voucher', { date: formatDateTimeMx(voucher, locale).replace(/\.$/, '') })
                : t('voucherNoDate')}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {voucher === null && (
              <Button variant="accent" loading={loading === 'pay'} disabled={loading !== null} onClick={pay}>
                {shipment.totalCents != null
                  ? t('button', { amount: formatMoneyCents(shipment.totalCents, locale) })
                  : t('buttonNoAmount')}
              </Button>
            )}
            <Button variant="ghost" disabled={loading !== null} onClick={() => setAskCancel(true)}>
              {t('cancel')}
            </Button>
          </div>
        </>
      )}

      <Modal
        open={askCancel}
        onClose={() => setAskCancel(false)}
        title={t('cancelTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAskCancel(false)}>
              {t('cancelKeep')}
            </Button>
            <Button variant="destructive" loading={loading === 'cancel'} onClick={cancel}>
              {t('cancelConfirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-text">{t('cancelBody')}</p>
      </Modal>

      <StripePaymentModal
        open={payment !== null}
        onClose={closePayment}
        clientSecret={payment?.clientSecret ?? null}
        returnUrl={shipmentReturnUrl(locale, id)}
        title={ts('payTitle')}
        amountLabel={payment ? formatMoneyCents(payment.totalCents, locale) : undefined}
        onConfirmingChange={(v) => {
          paying.current = v;
        }}
        onConfirmed={onConfirmed}
      />
    </div>
  );
}

/**
 * Aviso «tu retiro quedó guardado sin pagar» (al cerrar la ventana recién creado). Se retira solo cuando ese retiro
 * deja de estar pendiente o se está confirmando su pago.
 */
export function SavedWithdrawalNotice({ shipmentId }: { shipmentId: string }) {
  const t = useTranslations('shipments.pay');
  const marked = useConfirming(shipmentId);
  const query = useQuery({ queryKey: ['shipments'], queryFn: getShipments });
  const found = query.data?.find((s) => s.id === shipmentId);
  if (marked || (found && !isPendingWithdrawal(found))) return null;
  return (
    <div className="gutter mt-6">
      <p role="status" className="rule-note text-sm text-text" data-testid="withdrawal-saved">
        {t('saved')}
      </p>
    </div>
  );
}
