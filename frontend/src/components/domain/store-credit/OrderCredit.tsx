'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';

/** §CREDITO-TIENDA · cómo se pagó el pedido (las dos cifras del servidor). Sin crédito aplicado no se monta. */
export function OrderCreditSplit({ split }: { split: { appliedCents: number; cardCents: number } | null | undefined }) {
  if (!split || split.appliedCents <= 0) return null;
  return <Split split={split} />;
}

function Split({ split }: { split: { appliedCents: number; cardCents: number } }) {
  const t = useTranslations('storeCredit.order');
  const locale = useLocale() as AppLocale;
  return (
    <p className="mt-3 text-sm text-text" data-testid="order-credit-split">
      {t('split', { card: formatMoneyCents(split.cardCents, locale), credit: formatMoneyCents(split.appliedCents, locale) })}
    </p>
  );
}

/** La parte de un reembolso que volvió como crédito (`creditCents`); ⛔ no se resta aquí la parte de tarjeta. */
export function RefundCredit({ cents }: { cents: number | undefined }) {
  if (!cents) return null;
  return <Back cents={cents} />;
}

function Back({ cents }: { cents: number }) {
  const t = useTranslations('storeCredit.order');
  const locale = useLocale() as AppLocale;
  return (
    <span className="block w-full text-[13px] text-muted" data-testid="refund-credit">
      {t('refundCredit', { credit: formatMoneyCents(cents, locale) })}
    </span>
  );
}

/**
 * Panel · vista previa (o resultado) de un reembolso de una compra pagada con crédito: cada parte regresa por donde
 * entró. Las cifras son las del servidor; las partes en cero no se listan.
 */
export function RefundSplitList({ card, transfer, credit }: { card?: number; transfer?: number; credit: number }) {
  const t = useTranslations('storeCredit.admin.refund');
  const locale = useLocale() as AppLocale;
  const rows = ([['toCard', card], ['toTransfer', transfer], ['toCredit', credit]] as const).filter(([, cents]) => !!cents);
  return (
    <ul className="tabular flex flex-col gap-1" data-testid="refund-split">
      {rows.map(([key, cents]) => (
        <li key={key}>{t(key, { amount: formatMoneyCents(cents!, locale) })}</li>
      ))}
    </ul>
  );
}

/** Panel · reembolso manual: cuánto se transfiere y cuánto vuelve como crédito (las dos cifras del servidor). */
export function ManualCreditSplit({ m }: { m: { creditCents?: number; transferCents?: number } }) {
  if (!m.creditCents || m.transferCents == null) return null;
  return <Manual credit={m.creditCents} transfer={m.transferCents} />;
}

function Manual({ credit, transfer }: { credit: number; transfer: number }) {
  const t = useTranslations('storeCredit.admin.refund');
  const locale = useLocale() as AppLocale;
  return (
    <span className="block text-[13px] text-muted" data-testid="manual-credit-split">
      {t('manualSplit', { transfer: formatMoneyCents(transfer, locale), credit: formatMoneyCents(credit, locale) })}
    </span>
  );
}

/**
 * Panel · C1: el importe que acompaña a un reembolso es el TOTAL, crédito incluido. Esta línea dice qué parte es crédito
 * (`creditCents`) para que nadie lea el total como dinero a tarjeta o SPEI. Solo compara; ⛔ no resta.
 */
export function CreditOfTotal({ cents, total }: { cents: number | null | undefined; total: number }) {
  if (!cents) return null;
  return <OfTotal cents={cents} all={cents >= total} />;
}

function OfTotal({ cents, all }: { cents: number; all: boolean }) {
  const t = useTranslations('storeCredit.admin.refund');
  const locale = useLocale() as AppLocale;
  return (
    <span className="tabular block w-full text-[13px] text-text" data-testid="credit-of-total">
      {t(all ? 'allCreditOfTotal' : 'creditOfTotal', { credit: formatMoneyCents(cents, locale) })}
    </span>
  );
}
