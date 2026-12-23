'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/Button';
import { useSupportContact } from '@/hooks/useSupportContact';
import type { LakPickupDTO, SpeiPaymentDTO } from '@/types/contract';
import { LakAppointment } from './LakAppointment';
import { SpeiInstructions } from './SpeiInstructions';

export interface GuestSpeiScreenProps {
  orderNumber: string;
  email?: string;
  payment: SpeiPaymentDTO;
  /** Con `pickup_lak`: el lugar; la cita queda bloqueada hasta que el pago esté confirmado (SPEI-21). */
  pickup?: LakPickupDTO | null;
  /** Token de checkout (120 min) para ir al seguimiento; ausente en cuenta (ahí se va a «Mis pedidos»). */
  trackToken?: string;
  /** Con cuenta no hay token: el enlace va a «Mis pedidos». */
  accountOrders?: boolean;
  /** Con cuenta: el pedido recién creado; el enlace va a su detalle, donde se vuelven a leer las instrucciones. */
  orderId?: string;
}

/**
 * §SPEI B.1.11 — pantalla de confirmación de un pedido SPEI recién creado: aún NO está pagado, así que no dice «gracias por tu
 * compra»; muestra las instrucciones y el estado «esperando transferencia». ⛔ Sin importes propios (todo del servidor).
 */
export function GuestSpeiScreen({ orderNumber, email, payment, pickup, trackToken, accountOrders, orderId }: GuestSpeiScreenProps) {
  const t = useTranslations('checkout.spei');
  const tc = useTranslations('checkout.confirmation');
  const [copied, setCopied] = useState(false);
  const { contact } = useSupportContact();
  const titleRef = useRef<HTMLHeadingElement>(null);
  // SP-17: el invitado venía del pie del formulario y el botón desaparece (foco en `body`). Se sube sin animación y el
  // foco va al título; el primer Tab cae en «Copiar» el número. Con cuenta el foco es de las instrucciones (SP-1).
  useEffect(() => {
    if (accountOrders) return;
    document.documentElement.scrollTop = 0;
    titleRef.current?.focus({ preventScroll: true });
  }, [accountOrders]);

  async function copyOrderNumber() {
    try {
      await navigator.clipboard?.writeText(orderNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* el número sigue visible */
    }
  }

  return (
    <div className="gutter max-w-2xl py-14" data-testid="spei-screen">
      <p className="eyebrow">{t('screenEyebrow')}</p>
      <h1
        ref={titleRef}
        tabIndex={accountOrders ? undefined : -1}
        className="mt-4 font-serif text-[30px] leading-[1.1] text-text outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 lg:text-[40px]"
      >
        {t('screenTitle')}
      </h1>
      <div className="mt-8 flex flex-wrap items-baseline gap-4">
        <span className="eyebrow">{tc('orderNumber')}</span>
        <span data-testid="guest-order-number" className="font-mono text-[26px] leading-none text-text [overflow-wrap:anywhere]">
          {orderNumber}
        </span>
        <Button variant="ghost" size="sm" onClick={copyOrderNumber}>
          {copied ? tc('copied') : tc('copyOrderNumber')}
        </Button>
      </div>

      <SpeiInstructions
        clabe={payment.clabe}
        bankName={payment.bankName}
        reference={payment.reference}
        amountCents={payment.amountCents}
        amountRemainingCents={payment.amountRemainingCents}
        expiresAt={payment.expiresAt}
        hostedInstructionsUrl={payment.hostedInstructionsUrl}
        status="waiting"
        focusOnMount={accountOrders}
      />
      {accountOrders && (
        <p data-testid="spei-account-kept" className="mt-6 max-w-[560px] text-sm leading-relaxed text-text">
          {t('accountKept', { order: orderNumber })}
        </p>
      )}
      {email && <p className="mt-6 max-w-[560px] text-xs leading-relaxed text-muted [overflow-wrap:anywhere]">{t('emailNote')} {email}</p>}
      {/* SP-18: el navegador no guarda nada (equipo compartido): se vuelve por el correo. SP-31: sin buzón, sin esa frase. */}
      {!accountOrders && (
        <p data-testid="spei-guest-return" className="mt-3 max-w-[560px] text-sm leading-relaxed text-text [overflow-wrap:anywhere]">
          {t('guestReturn')}
          {contact ? ` ${t('deliveryFix', { contact })}` : null}
        </p>
      )}

      {pickup && <LakAppointment className="mt-10 border-t border-border pt-8" folio={orderNumber} place={pickup} awaitingPayment />}

      {(trackToken || accountOrders) && (
        <div className="mt-10 border-t border-border pt-8">
          <Link
            href={trackToken ? { pathname: '/pedido', query: { token: trackToken } } : orderId ? `/orders/${orderId}` : '/orders'}
            className="inline-flex min-h-[44px] items-center border border-text px-6 text-[11px] font-medium uppercase tracking-label text-text hover:bg-text hover:text-primary-fg"
          >
            {t('trackCta')}
          </Link>
        </div>
      )}
    </div>
  );
}
