'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { formatDateTimeMx, formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import type { SpeiUiStatus } from '@/lib/api/lak-spei';

export interface SpeiInstructionsProps {
  clabe: string;
  bankName: string;
  reference: string;
  /** Monto exacto, centavos (lo manda el servidor). */
  amountCents: number;
  /** Lo que aún falta; con pago parcial es menor que `amountCents`. */
  amountRemainingCents: number;
  expiresAt: string;
  hostedInstructionsUrl?: string;
  status: SpeiUiStatus;
  /** Recibido hasta ahora (centavos, del servidor); solo se pinta con `status='partial'`. */
  receivedCents?: number;
  /** Pantalla recién creada con cuenta: el bloque recibe el foco (y la vista sube al inicio de la página). */
  focusOnMount?: boolean;
}

/**
 * §SPEI B.1.11 — instrucciones de transferencia: CLABE, banco, referencia, monto exacto, vigencia y estado.
 * Misma pieza en la pantalla tras crear el pedido y en `/pedido`. ⛔ Nada se calcula aquí: `amountRemainingCents`
 * ya viene del servidor. `<dl>` para que un lector de pantalla lea cada dato con su etiqueta; los valores rompen
 * línea para no desbordar a 390 px.
 */
export function SpeiInstructions({
  clabe,
  bankName,
  reference,
  amountCents,
  amountRemainingCents,
  expiresAt,
  hostedInstructionsUrl,
  status,
  receivedCents,
  focusOnMount,
}: SpeiInstructionsProps) {
  const t = useTranslations('checkout.spei');
  const locale = useLocale() as AppLocale;
  const [copied, setCopied] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focusOnMount) return;
    // El cliente venía del pie del checkout: se sube (sin animación) para que se lea desde «Tu pedido está reservado».
    document.documentElement.scrollTop = 0;
    sectionRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  async function copyClabe() {
    try {
      await navigator.clipboard?.writeText(clabe);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* sin clipboard: la CLABE sigue visible y seleccionable */
    }
  }

  const statusLabel = status === 'paid' ? t('statusPaid') : status === 'partial' ? t('statusPartial') : t('statusWaiting');
  const row = 'flex flex-col gap-1 border-t border-border py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6';
  const dt = 'font-mono text-[11px] uppercase tracking-label text-muted';
  const dd = 'min-w-0 font-mono text-[15px] text-text [overflow-wrap:anywhere]';
  const showAmounts = status !== 'paid';

  return (
    <section
      ref={sectionRef}
      tabIndex={focusOnMount ? -1 : undefined}
      data-testid="spei-instructions"
      aria-labelledby="spei-title"
      className="mt-8 border-t-2 border-border-strong pt-8 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
    >
      <p className="eyebrow">{t('eyebrow')}</p>
      <h2 id="spei-title" className="mt-3 font-serif text-[24px] leading-tight text-text">
        {t('title')}
      </h2>
      <p
        data-testid="spei-status"
        role="status"
        className={`mt-4 font-mono text-[11px] uppercase tracking-label ${status === 'paid' ? 'text-success' : status === 'partial' ? 'text-accent' : 'text-muted'}`}
      >
        {statusLabel}
      </p>
      {showAmounts && <p className="mt-4 max-w-[560px] text-[15px] leading-[1.7] text-muted">{t('intro')}</p>}
      {status === 'partial' && receivedCents != null && (
        <p data-testid="spei-partial" className="mt-3 max-w-[560px] text-sm leading-relaxed text-text">
          {t('partialBody', {
            received: formatMoneyCents(receivedCents, locale),
            remaining: formatMoneyCents(amountRemainingCents, locale),
          })}
        </p>
      )}
      {showAmounts && (
        <>
          <dl className="mt-6 max-w-[560px]">
            <div className={row}>
              <dt className={dt}>{t('clabe')}</dt>
              <dd data-testid="spei-clabe" className={`${dd} tracking-[0.08em]`}>
                {clabe}
              </dd>
            </div>
            <div className={row}>
              <dt className={dt}>{t('bank')}</dt>
              <dd className={dd}>{bankName}</dd>
            </div>
            <div className={row}>
              <dt className={dt}>{t('reference')}</dt>
              <dd data-testid="spei-reference" className={dd}>
                {reference}
              </dd>
            </div>
            <div className={row}>
              <dt className={dt}>{status === 'partial' ? t('remaining') : t('amount')}</dt>
              <dd data-testid="spei-amount" className={`${dd} text-[18px]`}>
                {formatMoneyCents(status === 'partial' ? amountRemainingCents : amountCents, locale)}
              </dd>
            </div>
          </dl>
          <p data-testid="spei-expires" className="mt-4 border-t border-border pt-3 font-mono text-[12px] text-text">
            {t('expires', { date: formatDateTimeMx(expiresAt, locale) })}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <Button variant="secondary" size="sm" onClick={copyClabe} className="min-h-[44px]">
              {copied ? t('copied') : t('copy')}
            </Button>
            {hostedInstructionsUrl && (
              <a
                href={hostedInstructionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center text-sm text-accent underline underline-offset-4 hover:text-text"
              >
                {t('hosted')}
              </a>
            )}
            <span aria-live="polite" className="sr-only">
              {copied ? t('copied') : ''}
            </span>
          </div>
        </>
      )}
    </section>
  );
}
