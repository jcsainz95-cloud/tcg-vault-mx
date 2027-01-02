'use client';

/**
 * §CREDITO-TIENDA §8 · finanzas: deuda en crédito (total pendiente) y lo del periodo. Solo cifras del servidor
 * (`GET finance/pnl` + `GET admin/store-credit/summary`). Sin campos o todo en cero ⇒ no se monta.
 */
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getStoreCreditSummary } from '@/lib/api/store-credit';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import type { PnlDTO } from '@/types/contract';

type Fields = Pick<
  PnlDTO,
  'storeCreditOutstandingCents' | 'storeCreditRedeemedCents' | 'inventoryPurchasesCreditCents' | 'storeCreditBonusCents'
>;

export function FinanceCredit({ pnl }: { pnl: Fields | undefined }) {
  const any =
    pnl &&
    [pnl.storeCreditOutstandingCents, pnl.storeCreditRedeemedCents, pnl.inventoryPurchasesCreditCents, pnl.storeCreditBonusCents].some(
      (v) => !!v,
    );
  return any ? <Body pnl={pnl} /> : null;
}

function Body({ pnl }: { pnl: Fields }) {
  const t = useTranslations('storeCredit.admin');
  const locale = useLocale() as AppLocale;
  const summary = useQuery({ queryKey: ['store-credit-summary'], queryFn: getStoreCreditSummary, retry: false });
  const money = (v: number | undefined) => (v == null ? '—' : formatMoneyCents(v, locale));
  const s = summary.data;
  const rows: [string, number | undefined][] = [
    [t('pnl.redeemed'), pnl.storeCreditRedeemedCents],
    [t('pnl.purchases'), pnl.inventoryPurchasesCreditCents],
    [t('pnl.bonus'), pnl.storeCreditBonusCents],
  ];
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-4" data-testid="finance-store-credit">
      <h2 className="text-h2 font-semibold">{t('ficha.title')}</h2>
      <div>
        <p className="eyebrow">{t('outstanding')}</p>
        <p className="tabular font-serif text-[28px] leading-tight text-text" data-testid="credit-outstanding">
          {money(s?.outstandingCents ?? pnl.storeCreditOutstandingCents)}
        </p>
        <p className="text-xs text-muted">{t('pnl.outstandingNote')}</p>
        {s && (
          <p className="mt-1 text-xs text-muted">
            {t('summary.detail', { available: money(s.availableCents), reserved: money(s.reservedCents), accounts: s.accounts })}
          </p>
        )}
        {!!s?.frozenAccounts && <p className="text-xs text-accent">{t('summary.frozen', { count: s.frozenAccounts })}</p>}
      </div>
      <dl className="max-w-[520px] divide-y divide-border">
        {rows.map(([label, v]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 py-2 text-sm">
            <dt className="text-text">{label}</dt>
            <dd className="tabular font-mono text-text">{money(v)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
