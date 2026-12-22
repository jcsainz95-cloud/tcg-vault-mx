'use client';

import { useTranslations } from 'next-intl';
import { useRemainingMs } from './use-reservation-clock';

/**
 * §SPEI-PANTALLA SP-4 — `true` cuando `paymentExpiresAt ≤ ahora` (el pedido puede seguir `pending` hasta 15 min,
 * antes del barrido). Vivo: una pantalla abierta deja de enseñar la CLABE al vencer. Sin fecha legible, `false`.
 */
export function useSpeiLapsed(expiresAt: string | null | undefined): boolean {
  const left = useRemainingMs(expiresAt);
  return left !== null && left <= 0;
}

/** SP-4: en lugar de las instrucciones. ⛔ Sin CLABE ni «Copiar». */
export function SpeiLapsedNotice({ className = '' }: { className?: string }) {
  const t = useTranslations('checkout.spei');
  return (
    <div data-testid="spei-lapsed" className={`border-t-2 border-border-strong pt-6 ${className}`}>
      <p className="eyebrow">{t('eyebrow')}</p>
      <p role="status" className="mt-3 font-serif text-[24px] leading-tight text-accent">
        {t('lapsed')}
      </p>
    </div>
  );
}
