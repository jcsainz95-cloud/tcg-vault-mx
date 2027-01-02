'use client';

/**
 * §CREDITO-TIENDA (contrato §2/§6/§9) · «Usar mi crédito» en el checkout CON CUENTA. Todo importe llega de
 * `POST /checkout/quote` (`storeCredit`); aquí no se suma ni se resta. Sin `storeCredit` (sin saldo, apagado sin
 * saldo o servidor anterior) quien lo usa no monta nada.
 */
import { useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import type { StoreCreditQuoteDTO, StoreCreditSplitDTO } from '@/types/contract';

export interface StoreCreditSectionProps {
  credit: StoreCreditQuoteDTO;
  /** El reparto vigente (sesión si la hay, si no la cotización): lo decide el checkout. */
  split: StoreCreditSplitDTO | null;
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Con un código de descuento aplicado no se puede marcar (§2: no se combinan). */
  codeApplied: boolean;
  /** SPEI ofrecido en esta compra: al marcar se dice que el resto va con tarjeta. */
  speiOn: boolean;
  /** La cotización con crédito está en vuelo: las cifras en pantalla todavía no valen. */
  updating: boolean;
}

export function StoreCreditSection({ credit, split, checked, onChange, codeApplied, speiOn, updating }: StoreCreditSectionProps) {
  const t = useTranslations('storeCredit.checkout');
  const locale = useLocale() as AppLocale;
  const id = useId();
  const noteId = useId();

  const types = credit.scope.length
    ? new Intl.ListFormat(locale, { type: 'conjunction' }).format(credit.scope.map((s) => t(`type.${s}`)))
    : null;
  // El servidor bajó lo aplicado para dejar el cobro mínimo a la tarjeta (§2): solo se compara, no se calcula.
  const leftMinimum =
    credit.cardCents === 1000 && credit.appliedCents > 0 && credit.appliedCents < credit.balanceCents && credit.appliedCents < credit.eligibleCents;
  const reason =
    credit.unavailableReason === 'nothing_eligible'
      ? t('nothingEligible')
      : credit.unavailableReason === 'below_card_minimum'
        ? t('belowMinimum')
        : credit.unavailableReason === 'frozen'
          ? t('frozen')
          : null;

  return (
    <section data-testid="store-credit-section" className="mt-4 max-w-[620px] border border-border-control p-4">
      <label htmlFor={id} className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px] font-medium text-text">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={codeApplied || credit.unavailableReason === 'frozen'}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={noteId}
          className="h-5 w-5 shrink-0 accent-[var(--color-primary)]"
        />
        <span>{t('use', { balance: formatMoneyCents(credit.balanceCents, locale) })}</span>
      </label>
      <div id={noteId} className="pl-8 text-[13px] leading-[1.6] text-muted">
        {types && <p>{t('scope', { types })}</p>}
        {codeApplied && <p className="text-text">{t('noCode')}</p>}
        {checked && !codeApplied && <p>{t('noCode')}</p>}
        {checked && speiOn && <p>{t('noSpei')}</p>}
        {reason && <p className="text-text">{reason}</p>}
      </div>
      <div aria-live="polite">
        {checked && updating && <p className="mt-2 pl-8 font-mono text-[11px] text-muted">{t('updating')}</p>}
        {checked && !updating && split && (
          <>
            <StoreCreditSummary credit={split} />
            {leftMinimum && <p className="mt-2 text-[13px] leading-[1.6] text-text">{t('minimum')}</p>}
          </>
        )}
      </div>
    </section>
  );
}

/** Las dos cifras del pago: cuánto pone el crédito y cuánto la tarjeta. */
export function StoreCreditSummary({ credit }: { credit: { appliedCents: number; cardCents: number } }) {
  const t = useTranslations('storeCredit.checkout');
  const locale = useLocale() as AppLocale;
  return (
    <dl data-testid="store-credit-summary" className="mt-3 border-t border-border pt-3">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <dt className="text-text">{t('applied')}</dt>
        <dd className="tabular font-mono text-text">− {formatMoneyCents(credit.appliedCents, locale)}</dd>
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-3">
        <dt className="text-sm font-medium text-text">{t('card')}</dt>
        <dd className="tabular font-mono text-[22px] font-medium leading-none text-text">{formatMoneyCents(credit.cardCents, locale)}</dd>
      </div>
    </dl>
  );
}
