'use client';

import { useTranslations } from 'next-intl';
import { lakAppointmentUrl } from '@/lib/api/lak-spei';

export interface LakAppointmentProps {
  /** Folio del pedido, que va codificado en el texto del WhatsApp. */
  folio: string;
  /** Lugar de entrega (`pickupLak.name` y `.address` del servidor); sin él solo se pinta el aviso. */
  place?: { name: string; address: string };
  /** `true` ⇒ el pedido espera su transferencia: sin botón de cita hasta pagar (SPEI-21). */
  awaitingPayment?: boolean;
  className?: string;
}

/**
 * §LAK A.1.5 — «Agenda tu cita»: enlace de WhatsApp de trabajo con el folio prellenado. El número sale de
 * `CONTACT_PHONE` (`lakAppointmentUrl`), ⛔ nunca escrito aquí. Sin botón mientras el pago SPEI no esté confirmado.
 */
export function LakAppointment({ folio, place, awaitingPayment = false, className }: LakAppointmentProps) {
  const t = useTranslations('checkout.pickupLak');
  const href = awaitingPayment ? '' : lakAppointmentUrl(t('whatsappText', { folio }));
  return (
    <section data-testid="lak-appointment" aria-labelledby="lak-appointment-title" className={className}>
      <p className="eyebrow">{t('option')}</p>
      <h2 id="lak-appointment-title" className="mt-3 font-serif text-[22px] leading-tight text-text">
        {t('confirmTitle')}
      </h2>
      {place && (
        <p data-testid="lak-place" className="mt-3 max-w-[560px] text-sm leading-relaxed text-text [overflow-wrap:anywhere]">
          {place.name ? t('place', { name: place.name, address: place.address }) : place.address}
        </p>
      )}
      <p className="mt-3 max-w-[560px] text-sm leading-relaxed text-muted">
        {awaitingPayment ? t('confirmBodySpei') : t('confirmBody')}
      </p>
      {href && (
        <a
          data-testid="lak-whatsapp"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-5 inline-flex min-h-[44px] max-w-full items-center justify-center border border-text bg-text px-6 text-center text-[11px] font-medium uppercase tracking-label text-primary-fg hover:bg-transparent hover:text-text"
        >
          {t('whatsappCta')}
        </a>
      )}
    </section>
  );
}
