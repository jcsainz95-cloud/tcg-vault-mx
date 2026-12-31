'use client';

import { useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { SellPayoutMethod } from '@/types/contract';

export interface PayoutChoiceProps {
  value: SellPayoutMethod;
  onChange: (next: SellPayoutMethod) => void;
  /** Lo que se transferiría; `null` ⇒ el servidor no manda la cifra vigente y se dice en palabras. */
  cashCents: number | null;
  creditCents: number;
  bonusPct: number;
  disabled?: boolean;
}

/**
 * §CREDITO-TIENDA · la elección «Transferencia | Crédito en tienda». Radios NATIVOS dentro de un `fieldset` con
 * `legend` (flechas del teclado, lector de pantalla); el texto de cada `label` —medio y cifra— es su nombre. La
 * elegida se distingue por el punto del radio y el borde de tinta, no solo por color. A 390 px, una bajo la otra.
 */
export function PayoutChoice({ value, onChange, cashCents, creditCents, bonusPct, disabled }: PayoutChoiceProps) {
  const t = useTranslations('storeCredit.choose');
  const locale = useLocale() as AppLocale;
  const name = useId();
  const noteId = useId();

  const option = (kind: SellPayoutMethod, label: string, cents: number | null, badge?: string) => (
    <label
      className={cn(
        'flex min-h-[72px] cursor-pointer items-start gap-3 border p-4 has-[:focus-visible]:shadow-focus',
        value === kind ? 'border-text bg-surface-2' : 'border-border-control',
        disabled && 'cursor-not-allowed',
      )}
      data-testid={`payout-option-${kind}`}
    >
      <input
        type="radio"
        name={name}
        value={kind}
        checked={value === kind}
        disabled={disabled}
        onChange={() => onChange(kind)}
        aria-describedby={noteId}
        className="mt-1 h-5 w-5 shrink-0 accent-[var(--color-primary)]"
      />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-text">
          {label}
          {badge && <span className="border border-accent px-1.5 font-mono text-[11px] uppercase text-accent">{badge}</span>}
        </span>
        {cents == null ? (
          <span className="text-[13px] text-muted">{t('cashPending')}</span>
        ) : (
          <span className="tabular font-mono text-[24px] font-medium leading-tight text-text">{formatMoneyCents(cents, locale)}</span>
        )}
      </span>
    </label>
  );

  return (
    <fieldset data-testid="payout-choice" className="min-w-0">
      <legend className="eyebrow mb-3 text-text">{t('title')}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {option('spei', t('cashLabel'), cashCents)}
        {option('store_credit', t('creditLabel'), creditCents, t('badge', { pct: bonusPct }))}
      </div>
      <p id={noteId} className="mt-3 text-[13px] leading-[1.6] text-muted">
        {t('note')}
      </p>
    </fieldset>
  );
}
