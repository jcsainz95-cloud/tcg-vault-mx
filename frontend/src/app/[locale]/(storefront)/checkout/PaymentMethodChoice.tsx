'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/cn';
import type { PaymentMethodKind } from '@/types/contract';

export function ChoiceMark({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-[50%] border', on ? 'border-primary' : 'border-border-strong')}
    >
      {on && <span className="h-2.5 w-2.5 rounded-[50%] bg-primary" />}
    </span>
  );
}

export interface PaymentMethodChoiceProps {
  value: PaymentMethodKind;
  onChange: (next: PaymentMethodKind) => void;
  /** `speiAvailable` del servidor (§SPEI B.3). `false`/ausente ⇒ este componente no se monta (lo decide quien lo usa). */
  speiTtlHours?: number;
}

/**
 * §SPEI — elección del método de pago. Solo se monta con `speiAvailable=true`. Dos botones `aria-pressed` ≥ 44 px
 * (misma forma que el destino de envío); el estado no depende del color (anillo con punto).
 */
export function PaymentMethodChoice({ value, onChange, speiTtlHours }: PaymentMethodChoiceProps) {
  const t = useTranslations('checkout.paymentMethod');
  const opt = (kind: PaymentMethodKind, label: string, hint?: string) => (
    <button
      type="button"
      aria-pressed={value === kind}
      data-testid={`payment-method-${kind}`}
      onClick={() => onChange(kind)}
      className="flex min-h-[44px] w-full items-center gap-3 py-1 text-left text-sm text-text"
    >
      <ChoiceMark on={value === kind} />
      <span className="min-w-0 flex-1">
        <span className={value === kind ? 'text-text' : 'text-text underline underline-offset-4'}>{label}</span>
        {hint && value === kind && <span className="mt-1 block font-mono text-[11px] leading-snug text-muted">{hint}</span>}
      </span>
    </button>
  );
  return (
    <section aria-labelledby="guest-payment-method" className="mt-2 border-b border-border py-1">
      <h2 id="guest-payment-method" className="eyebrow pt-3">
        {t('eyebrow')}
      </h2>
      {opt('card', t('card'))}
      {opt('spei', t('spei'), speiTtlHours ? t('speiHint', { hours: speiTtlHours }) : undefined)}
    </section>
  );
}
