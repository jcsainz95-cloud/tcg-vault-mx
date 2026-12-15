'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { CustomerItemRefundInfo } from '@/types/contract';

/**
 * **La línea de estado de una carta del cliente** (`DESIGN_SYSTEM §37.7` · contrato `_BOVEDA_WA_ACC_4 §4.1`, excepción del
 * dueño 2026-12-15). Un solo componente para el pedido y el retiro.
 *
 * - Reembolso ejecutado (`refund`, `amountCents`) ⇒ **«Reembolsada · MX$X»**, SIN razón ni «no salió / no la encontramos /
 *   dañada» (el `kind` y el `reason` crudos no se pintan).
 * - ⛔ Reemplazo y faltante en curso NO existen para el cliente: en cualquier otro estado la línea se ve normal (no pinta nada).
 * - `originRefunded` ⇒ **«Ya no está en tu bóveda: este pedido se reembolsó.»** (§37.10d).
 *
 * Sin nada que decir no pinta nada: ausencia de dato ⇒ ausencia de línea.
 */
export function OrderItemStatusLine({
  refund,
  refundedCents,
  originRefunded,
  className,
}: {
  refund?: CustomerItemRefundInfo | null;
  /** `lineStatus='refunded'` ⇒ `refundedCents` del servidor (§4.2). Gana `refund.amountCents` si ambos vienen. */
  refundedCents?: number | null;
  originRefunded?: boolean;
  className?: string;
}) {
  const t = useTranslations('orders.item');
  const locale = useLocale() as AppLocale;

  if (originRefunded) {
    return (
      <p className={cn('text-sm text-text', className)} data-testid="item-origin-refunded">
        {t('originRefunded')}
      </p>
    );
  }

  const amount = refund?.amountCents ?? refundedCents ?? null;
  if (amount != null) {
    return (
      <p className={cn('text-sm text-text', className)} data-testid="item-refund">
        {t('refundedLine', { amount: formatMoneyCents(amount, locale) })}
      </p>
    );
  }

  return null;
}
