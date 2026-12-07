'use client';

import { useTranslations } from 'next-intl';
import { failureReasonView } from '@/lib/api/order-recovery';
import type { OrderFailureReason as Reason } from '@/types/contract';

/**
 * §PEDIDOS-FALLIDOS (PF-12) — la frase del motivo de un pedido fallido, en el idioma del panel.
 * `null` ⇒ «Sin motivo registrado» (no se infiere el pasado). `bank_declined` con código de fraude/robo ⇒ solo
 * «El banco rechazó el pago»; un código desconocido ⇒ también la frase genérica.
 */
export function OrderFailureReason({
  reason,
  detail,
  withHint = false,
  showTechnical = false,
  testId,
}: {
  reason: Reason | null | undefined;
  detail?: string | null;
  /** Detalle del pedido: añade «(venció la reserva de 60 min)». */
  withHint?: boolean;
  /** Detalle del pedido: código técnico secundario. */
  showTechnical?: boolean;
  testId?: string;
}) {
  const t = useTranslations('admin.m3.failure');
  const v = failureReasonView(reason, detail);
  const main =
    v.reasonKey === 'bank_declined' && v.detailKey
      ? t('bankWith', { detail: t(`detail.${v.detailKey}`) })
      : t(`reason.${v.reasonKey}`);
  const hint = withHint && (v.reasonKey === 'expired' || v.reasonKey === 'superseded' || v.reasonKey === 'internal_error')
    ? t(`hint.${v.reasonKey}`)
    : null;
  return (
    <span className="flex flex-col" data-testid={testId}>
      <span>
        {main}
        {hint ? <span className="text-muted"> ({hint})</span> : null}
      </span>
      {showTechnical && v.technicalCode && (
        <span className="font-mono text-xs text-muted">{t('technical', { code: v.technicalCode })}</span>
      )}
    </span>
  );
}
