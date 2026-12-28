'use client';

import { useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { cn } from '@/lib/cn';
import { formatDateTimeMx } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import type { AdminShipmentDTO, ExternalTrackingDTO, ExternalTrackingState } from '@/types/contract';

/**
 * §RASTREO-GUIAS-FUERA (`API_CONTRACT_RASTREO_GUIAS_FUERA.md` §7-§8): qué pasa con el seguimiento automático de una
 * guía hecha fuera del panel. El estado lo deriva el servidor; aquí solo se traduce. ⛔ No quita ningún botón:
 * la entrega a mano sigue disponible en todos los estados.
 */
const NEEDS_ATTENTION: readonly ExternalTrackingState[] = ['unsupported_carrier', 'not_found', 'carrier_unavailable', 'old_events', 'stopped', 'duplicate_number'];
const needsAttention = (s: ExternalTrackingState) => NEEDS_ATTENTION.includes(s);

/** En la tarjeta del envío (sin región viva: hay una por fila). */
export function ExternalTrackingLines({ shipment }: { shipment: AdminShipmentDTO }) {
  const t = useTranslations('admin.m4.externalTracking');
  const tCarrier = useTranslations('admin.m4.carrierStatus');
  const tLabel = useTranslations('admin.m4.label');
  const locale = useLocale() as AppLocale;
  const tracking = shipment.externalTracking;
  if (!tracking) return null;
  // Envío cerrado: ya no hay nada que seguir ni que pedirle al operador; queda el último movimiento.
  const closed = shipment.status === 'entregado' || shipment.status === 'cancelado';
  const attention = !closed && needsAttention(tracking.state);
  const statusLabel = (s: string) => (tCarrier.has(s) ? tCarrier(s) : s);
  const alert = shipment.carrierAlert;
  if (closed && !tracking.lastStatus && !alert) return null;

  return (
    <div className="flex flex-col gap-2 text-sm text-text">
      <div
        className={cn('flex flex-col gap-1', attention && 'border-l-2 border-accent pl-3')}
        data-testid={`external-tracking-${shipment.id}`}
        data-attention={attention}
      >
        {!closed && <p>{t(tracking.state, { carrier: shipment.carrier ?? '—', folio: tracking.duplicateFolio ?? '—' })}</p>}
        {tracking.lastStatus && (
          <p className="text-muted">
            {t('lastScan', { status: statusLabel(tracking.lastStatus), date: formatDateTimeMx(tracking.lastStatusAt, locale) })}
          </p>
        )}
      </div>
      {/* §4: devoluciones y problemas levantan `carrierAlert` igual que en una guía comprada. */}
      {alert && (
        <Banner variant="warning" role="none">
          <p>{tLabel('alert', { status: statusLabel(alert.status), date: formatDateTimeMx(alert.at, locale) })}</p>
          {alert.detail && <p>“{alert.detail}”</p>}
          <p>{tLabel('alertNote')}</p>
        </Banner>
      )}
    </div>
  );
}

/** Al guardar la guía a mano: `alert` si hay algo que revisar; `status` si todo va solo. */
export function ExternalTrackingNotice({ tracking, carrier }: { tracking: ExternalTrackingDTO; carrier: string }) {
  const t = useTranslations('admin.m4.externalTracking');
  const attention = needsAttention(tracking.state);
  // Se guarda desde una tarjeta que puede estar muy abajo: lo que pide revisión se trae a la vista (sin animar).
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (attention) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [attention]);
  return (
    <div ref={ref} data-testid="external-tracking-notice" role={attention ? 'alert' : 'status'}>
      <Banner variant={attention ? 'warning' : 'info'} role="none">
        <p className="text-text">{t(tracking.state, { carrier, folio: tracking.duplicateFolio ?? '—' })}</p>
      </Banner>
    </div>
  );
}
