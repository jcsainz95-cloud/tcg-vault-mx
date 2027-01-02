'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import type { ShipmentDTO } from '@/types/contract';

/**
 * Motivo de un retiro cancelado por reembolso de la compra (`cancelReason='emptied_by_refund'`), igual en la lista
 * y en el detalle. Con monto devuelto (`refundedCents` del servidor) lo dice; ⛔ sin él no afirma si se cobró o no.
 */
export function CancelledEmptiedNote({
  shipment,
  className,
}: {
  shipment: Pick<ShipmentDTO, 'status' | 'cancelReason' | 'refundedCents'>;
  className?: string;
}) {
  const t = useTranslations('shipments');
  const locale = useLocale() as AppLocale;
  if (shipment.status !== 'cancelado' || shipment.cancelReason !== 'emptied_by_refund') return null;
  const refunded = shipment.refundedCents ?? 0;
  return (
    <p className={className} data-testid="cancelled-emptied-note">
      {refunded > 0 ? t('cancelledEmptiedRefunded', { amount: formatMoneyCents(refunded, locale) }) : t('cancelledEmptied')}
    </p>
  );
}
