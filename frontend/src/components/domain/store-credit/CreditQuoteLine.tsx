'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import { cn } from '@/lib/cn';

/**
 * §CREDITO-TIENDA · «O MX$X en crédito» bajo la cifra en efectivo del cotizador. La cifra llega del servidor
 * (`creditPriceCents`); sin ella (`null`/ausente: crédito apagado o servidor anterior) no se monta nada.
 */
export function CreditQuoteLine({ cents, each, className }: { cents: number | null | undefined; each?: boolean; className?: string }) {
  if (cents == null) return null;
  return <Line cents={cents} each={each} className={className} />;
}

function Line({ cents, each, className }: { cents: number; each?: boolean; className?: string }) {
  const t = useTranslations('storeCredit.quote');
  const locale = useLocale() as AppLocale;
  return (
    <span data-testid="credit-quote-line" className={cn('block font-mono text-[12px] leading-snug tabular-nums text-text', className)}>
      {t(each ? 'creditEach' : 'credit', { amount: formatMoneyCents(cents, locale) })}
    </span>
  );
}

/** Aviso con el porcentaje de `quote-policy` (nunca un número fijo). Sin `storeCredit` no se monta. */
export function CreditBanner({
  storeCredit,
  kind = 'banner',
  className,
}: {
  storeCredit: { bonusPct: number } | null | undefined;
  kind?: 'banner' | 'total';
  className?: string;
}) {
  if (!storeCredit) return null;
  return <Banner bonusPct={storeCredit.bonusPct} kind={kind} className={className} />;
}

function Banner({ bonusPct, kind, className }: { bonusPct: number; kind: 'banner' | 'total'; className?: string }) {
  const t = useTranslations('storeCredit.quote');
  return (
    <p data-testid={`credit-${kind}`} className={cn('text-[13px] leading-[1.6] text-text', className)}>
      {t(kind, { pct: bonusPct })}
    </p>
  );
}
