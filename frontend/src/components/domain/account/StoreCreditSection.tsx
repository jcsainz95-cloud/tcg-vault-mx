'use client';

/**
 * §CREDITO-TIENDA · «Mi crédito» (`GET /users/me/store-credit`). Saldo, apartado y movimientos tal como los manda el
 * servidor. La sección solo existe si hay algo que contar (lo decide `AccountView`): sin saldo ni movimientos, o
 * contra un servidor anterior, la cuenta se ve como siempre.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { getMyStoreCredit } from '@/lib/api/store-credit';
import type { AppLocale } from '@/i18n/routing';
import { formatDate, formatMoneyCents } from '@/lib/format';
import type { StoreCreditEntryDTO, StoreCreditPageDTO } from '@/types/contract';
import { Button } from '@/components/ui/Button';
import { SectionShell } from './SectionShell';

export const STORE_CREDIT_PAGE_SIZE = 10;

export function useMyStoreCredit(enabled: boolean, page = 1) {
  return useQuery({
    queryKey: ['my-store-credit', page],
    queryFn: () => getMyStoreCredit(page, STORE_CREDIT_PAGE_SIZE),
    enabled,
    retry: false,
  });
}

export function hasStoreCredit(data: StoreCreditPageDTO | undefined): boolean {
  return !!data && (data.balanceCents > 0 || data.reservedCents > 0 || data.total > 0);
}

/** Importe con signo escrito (no solo color); el consumo vale 0 y no lleva cifra. */
export function EntryAmount({ cents }: { cents: number }) {
  const locale = useLocale() as AppLocale;
  const t = useTranslations('storeCredit.account');
  // El consumo vale 0 (el saldo ya bajó al apartar): se dice con palabras, no con «—».
  if (cents === 0) return <span className="text-right text-[12px] text-muted">{t('alreadyHeld')}</span>;
  return (
    <span className="tabular whitespace-nowrap font-mono text-sm text-text">
      {cents > 0 ? '+' : '−'} {formatMoneyCents(Math.abs(cents), locale)}
    </span>
  );
}

function EntryRef({ entry }: { entry: StoreCreditEntryDTO }) {
  const t = useTranslations('storeCredit.account');
  const link = 'underline underline-offset-4 hover:text-accent';
  if (entry.sellRequestId) {
    return (
      <Link href={`/buylist/requests/${entry.sellRequestId}`} className={link}>
        {t('sellRef')}
      </Link>
    );
  }
  return entry.orderNumber ? <span className="font-mono">{t('orderRef', { ref: entry.orderNumber })}</span> : null;
}

export function StoreCreditAccountSection({ first }: { first: StoreCreditPageDTO }) {
  const t = useTranslations('storeCredit.account');
  const locale = useLocale() as AppLocale;
  const [page, setPage] = useState(1);
  const query = useMyStoreCredit(page > 1, page);
  const data = page === 1 ? first : (query.data ?? first);
  const pages = Math.max(1, Math.ceil(data.total / STORE_CREDIT_PAGE_SIZE));

  return (
    <SectionShell id="credit" title={t('title')}>
      <p className="eyebrow">{t('balance')}</p>
      <p data-testid="credit-balance" className="tabular mt-2 font-serif text-[40px] leading-none text-text">
        {formatMoneyCents(data.balanceCents, locale)}
      </p>
      {data.reservedCents > 0 && (
        <p className="mt-2 text-sm text-muted">{t('reserved', { amount: formatMoneyCents(data.reservedCents, locale) })}</p>
      )}
      {data.frozen && (
        <p role="status" className="mt-3 text-sm text-accent">
          {t('frozen')}
        </p>
      )}
      <p className="mt-3 max-w-[52ch] text-[13px] leading-[1.6] text-muted">{t('note')}</p>

      <h3 className="eyebrow mt-8">{t('history')}</h3>
      {data.data.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{t('empty')}</p>
      ) : (
        <ul className="mt-2 divide-y divide-border" data-testid="credit-entries">
          {data.data.map((e) => (
            <li key={e.id} className="flex items-baseline justify-between gap-4 py-3">
              <span className="min-w-0">
                <span className="block text-sm text-text">{t(`kind.${e.kind === 'devolucion' && e.amountCents < 0 ? 'devolucionReversa' : e.kind}`)}</span>
                <span className="mt-1 flex flex-wrap gap-x-2 text-[12px] text-muted">
                  <span>{formatDate(e.createdAt, locale)}</span>
                  <EntryRef entry={e} />
                </span>
              </span>
              <EntryAmount cents={e.amountCents} />
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between gap-3">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            {t('prev')}
          </Button>
          <span className="font-mono text-[11px] text-muted">{t('page', { page, pages })}</span>
          <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            {t('next')}
          </Button>
        </div>
      )}
    </SectionShell>
  );
}
