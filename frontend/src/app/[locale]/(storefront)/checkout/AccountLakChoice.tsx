'use client';

import { useTranslations } from 'next-intl';
import type { LakPickupDTO } from '@/types/contract';
import { ChoiceMark } from './PaymentMethodChoice';

export type AccountDestination = 'vault' | 'pickup';

export interface AccountLakChoiceProps {
  value: AccountDestination;
  onChange: (next: AccountDestination) => void;
  pickup: LakPickupDTO;
}

/**
 * §LAK A.1.2 — con cuenta, la compra se guarda en la bóveda (de hoy) o se recoge en Lak con cita, sin costo. Dos botones
 * `aria-pressed` ≥ 44 px; la dirección sale del servidor (`pickupLak.address`), ⛔ nunca escrita aquí.
 */
export function AccountLakChoice({ value, onChange, pickup }: AccountLakChoiceProps) {
  const t = useTranslations('checkout');
  const row = 'flex min-h-[44px] w-full items-center gap-3 text-left text-sm text-text';
  return (
    <section aria-labelledby="account-destination-group" className="mt-4 max-w-[620px] border-y border-border py-1">
      <h2 id="account-destination-group" className="sr-only">
        {t('destination.eyebrow')}
      </h2>
      <button type="button" aria-pressed={value === 'vault'} data-testid="account-destination-vault" onClick={() => onChange('vault')} className={row}>
        <ChoiceMark on={value === 'vault'} />
        <span className={value === 'vault' ? 'min-w-0 flex-1' : 'min-w-0 flex-1 underline underline-offset-4'}>{t('destination.vault')}</span>
      </button>
      <button type="button" aria-pressed={value === 'pickup'} data-testid="account-destination-pickup" onClick={() => onChange('pickup')} className={row}>
        <ChoiceMark on={value === 'pickup'} />
        <span className={value === 'pickup' ? 'min-w-0 flex-1' : 'min-w-0 flex-1 underline underline-offset-4'}>{t('pickupLak.option')}</span>
        <span className="tabular shrink-0 font-mono text-[11px] text-muted">{t('pickupLak.free')}</span>
      </button>
      {value === 'pickup' && (
        <div data-testid="pickup-details" className="pb-3 pl-8 text-xs leading-relaxed text-muted">
          <p className="[overflow-wrap:anywhere]">{t('pickupLak.place', { name: pickup.name, address: pickup.address })}</p>
          <p className="mt-1">{t('pickupLak.hint')}</p>
        </div>
      )}
    </section>
  );
}
