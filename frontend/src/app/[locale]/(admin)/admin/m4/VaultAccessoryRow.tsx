'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import type { AccessoryPhotoDTO, MissingReason, PreparationItemStatus, VaultAccessoryMissingRefundDTO } from '@/types/contract';
import { formatMoneyCents } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';
import { AccessoryPhoto } from '@/components/domain/accessories/AccessoryPhoto';
import { QuantityStepper } from '@/components/domain/accessories/QuantityStepper';
import { LABEL, TAG } from './prep-shared';

/**
 * §BOVEDA-WA-ACC (2.4 y 2.6) — una línea de accesorio con palomeo y faltante, para la tarjeta de colocación y para el
 * retiro. ⛔ Ninguna cifra se calcula aquí: el importe de «faltan k» es `refundByQtyCents[k−1]` del servidor; la foto es
 * `photo.thumbUrl` (⛔ nunca se arma una URL desde `photoVersion`).
 */
export interface VaultAccessoryMarkBody {
  status: PreparationItemStatus;
  missingQty?: number;
  missingReason?: MissingReason;
}

export function VaultAccessoryRow({
  testId,
  title,
  subtitle,
  photo,
  quantity,
  prepStatus,
  missingQty,
  missingReason,
  editable,
  busy,
  error,
  locale,
  refundByQtyCents,
  /** Componente de un paquete: o están todas o falta el paquete (P-AC-3). */
  allOrNothing = false,
  bundleRefundCents,
  settledWithoutStock = false,
  refunded = false,
  missingRefund = null,
  canRefundMissing = false,
  refundBusy = false,
  onRefundMissing,
  onMark,
}: {
  testId: string;
  title: string;
  subtitle?: string | null;
  photo: AccessoryPhotoDTO | null;
  quantity: number;
  prepStatus: PreparationItemStatus;
  missingQty: number;
  missingReason: MissingReason | null;
  editable: boolean;
  busy: boolean;
  error: string | null;
  locale: AppLocale;
  refundByQtyCents?: number[] | null;
  allOrNothing?: boolean;
  bundleRefundCents?: number | null;
  settledWithoutStock?: boolean;
  refunded?: boolean;
  /** §2.6: oferta de reembolso del faltante (monto del servidor). */
  missingRefund?: VaultAccessoryMissingRefundDTO | null;
  canRefundMissing?: boolean;
  refundBusy?: boolean;
  onRefundMissing?: () => void;
  onMark: (body: VaultAccessoryMarkBody) => void;
}) {
  const t = useTranslations('admin.m4.prep.ship.accessory');
  const tv = useTranslations('admin.m4.prep.vault.accessory');
  const nameId = useId();
  const [missOpen, setMissOpen] = useState(false);
  const [k, setK] = useState(1);
  const [reason, setReason] = useState<MissingReason>('not_found');
  const locked = refunded;
  const aria = (action: string) => t('actionAria', { action, name: title, n: quantity });
  const mark = (status: PreparationItemStatus, qty?: number, why?: MissingReason) =>
    onMark(status === 'missing' ? { status, missingQty: qty, missingReason: why } : { status });
  const preview = refundByQtyCents?.[k - 1];

  return (
    <li
      data-testid={testId}
      data-prep-status={prepStatus}
      className={cn(
        'flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0 sm:flex-row sm:gap-4',
        prepStatus === 'picked' && 'border-l-2 border-l-text pl-3',
        prepStatus === 'missing' && 'border-l-2 border-l-accent pl-3',
      )}
    >
      <div className="flex shrink-0 items-start gap-3 sm:w-32">
        {photo ? (
          <AccessoryPhoto src={photo.thumbUrl} alt="" fallbackText={title} className="h-12 w-12" />
        ) : (
          <div className="h-12 w-12 border border-dashed border-border" aria-hidden />
        )}
        <span className="tabular font-mono text-[20px] leading-none text-text">{t('qty', { n: quantity })}</span>
      </div>

      {editable && !locked && (
        <div className="order-last flex flex-col gap-2 sm:order-none sm:w-44 sm:shrink-0 print:hidden">
          <div role="group" aria-labelledby={`${nameId}-n`} className="flex flex-wrap gap-3 sm:flex-col sm:gap-2">
            {prepStatus !== 'pending' ? (
              <Button size="sm" variant="ghost" className="min-h-[44px]" aria-label={aria(t('undo'))} loading={busy} onClick={() => mark('pending')}>
                {t('undo')}
              </Button>
            ) : allOrNothing || quantity === 1 ? (
              <>
                <Button size="sm" variant="secondary" className="min-h-[44px]" aria-label={aria(quantity === 1 ? t('pick') : t('pickMany'))} disabled={busy} onClick={() => mark('picked')}>
                  {quantity === 1 ? t('pick') : t('pickMany')}
                </Button>
                <Button size="sm" variant="ghost" className="min-h-[44px]" aria-label={aria(t('miss'))} disabled={busy} onClick={() => mark('missing', quantity, 'not_found')}>
                  {t('miss')}
                </Button>
                <Button size="sm" variant="ghost" className="min-h-[44px]" aria-label={aria(t('damaged'))} disabled={busy} onClick={() => mark('missing', quantity, 'damaged')}>
                  {t('damaged')}
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" variant="secondary" className="min-h-[44px]" aria-label={aria(t('pickMany'))} disabled={busy} onClick={() => mark('picked')}>
                  {t('pickMany')}
                </Button>
                <Button size="sm" variant="ghost" className="min-h-[44px]" aria-label={aria(t('missSome'))} aria-expanded={missOpen} disabled={busy} onClick={() => setMissOpen((v) => !v)}>
                  {t('missSome')}
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p id={`${nameId}-n`} className="text-[15px] text-text">
          {title}
        </p>
        {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
        {allOrNothing && prepStatus === 'pending' && editable && <p className="text-xs text-muted">{tv('bundleAllOrNothing')}</p>}
        {settledWithoutStock && (
          <div className="flex flex-col gap-0.5">
            <p className={cn(TAG, 'text-accent')}>{t('noStock')}</p>
            <p className="text-sm text-text">{t('noStockBody')}</p>
          </div>
        )}
        {prepStatus === 'picked' && <p className={cn(TAG, 'text-text')}>{t('picked')}</p>}
        {prepStatus === 'missing' && (
          <p className={cn(TAG, 'flex flex-wrap gap-2 text-accent')}>
            {!allOrNothing && quantity > 1 ? <span>{t('missingOf', { k: missingQty, n: quantity })}</span> : missingReason !== 'damaged' && <span>{t('missing')}</span>}
            {missingReason === 'damaged' && <span>{t('damagedTag')}</span>}
          </p>
        )}

        {missOpen && prepStatus === 'pending' && !allOrNothing && (
          <div className="flex flex-col gap-3 border-l-2 border-border pl-3">
            <QuantityStepper label={t('howMany')} value={k} min={1} max={quantity} onChange={setK} compact />
            <fieldset className="flex flex-col gap-1">
              <legend className={LABEL}>{t('reasonLegend')}</legend>
              {(['not_found', 'damaged'] as const).map((r) => (
                <label key={r} className="flex min-h-[44px] items-center gap-3 text-sm text-text">
                  <input type="radio" name={`${nameId}-reason`} checked={reason === r} onChange={() => setReason(r)} />
                  {r === 'not_found' ? t('reasonNotFound') : t('reasonDamaged')}
                </label>
              ))}
            </fieldset>
            {preview !== undefined && <p className="tabular text-sm text-text">{tv('refundPreview', { amount: formatMoneyCents(preview, locale) })}</p>}
            <div className="flex gap-3">
              <Button size="sm" variant="secondary" className="min-h-[44px]" loading={busy} onClick={() => mark('missing', k, reason)}>
                {t('markCta')}
              </Button>
              <Button size="sm" variant="ghost" className="min-h-[44px]" onClick={() => setMissOpen(false)}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        )}

        {prepStatus === 'missing' && refundByQtyCents && missingQty >= 1 && refundByQtyCents[missingQty - 1] !== undefined && (
          <p className="tabular text-sm text-text print:hidden">{tv('refundPreview', { amount: formatMoneyCents(refundByQtyCents[missingQty - 1]!, locale) })}</p>
        )}
        {prepStatus === 'missing' && bundleRefundCents != null && (
          <p className="tabular text-sm text-text print:hidden">{tv('bundleRefundPreview', { amount: formatMoneyCents(bundleRefundCents, locale) })}</p>
        )}
        {prepStatus === 'missing' && missingRefund?.state === 'offered' && onRefundMissing && (
          <div className="flex flex-col gap-1 print:hidden" data-testid={`${testId}-refund`}>
            {missingRefund.lastAttemptFailed && (
              <p role="alert" className="text-sm text-text" data-testid={`${testId}-refund-failed`}>
                {t('refundFailed')}
              </p>
            )}
            <p className="tabular text-sm text-text">{t('refundPending', { amount: formatMoneyCents(missingRefund.refundCents, locale) })}</p>
            <Button
              size="sm"
              variant="secondary"
              className="min-h-[44px] self-start"
              loading={refundBusy}
              disabled={!canRefundMissing || refundBusy}
              aria-describedby={canRefundMissing ? undefined : `${nameId}-ro`}
              onClick={onRefundMissing}
            >
              {t('refundCta', { amount: formatMoneyCents(missingRefund.refundCents, locale) })}
            </Button>
            {!canRefundMissing && (
              <p id={`${nameId}-ro`} className="text-xs text-muted">
                {t('refundOperatorOnly')}
              </p>
            )}
          </div>
        )}
        {prepStatus === 'missing' && missingRefund?.state === 'closed' && <p className={cn(TAG, 'text-text')}>{t('refundClosed')}</p>}
        {prepStatus === 'missing' && missingRefund?.state === 'refunded' && <p className={cn(TAG, 'text-text')}>{t('refunded')}</p>}
        {locked && <p className="text-sm text-text print:hidden">{t('refundedLocked')}</p>}
        {error && (
          <p role="alert" className="text-sm text-text">
            {error}
          </p>
        )}
      </div>
    </li>
  );
}
