'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getBountySuggestions } from '@/lib/api/bounty-suggestions';
// `lib/api` cablea la simulación de `getBountySuggestions`: sin este import no hay mock.
import '@/lib/api';
import { formatDate, formatMoneyCents } from '@/lib/format';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { useErrorMessage } from '@/components/ui/QueryState';
import { FinishMark } from '@/components/domain/FinishMark';
import type { BountySuggestionRowDTO, BountySuggestionsResponse } from '@/types/contract';
import type { AppLocale } from '@/i18n/routing';
import { bountyRowKey } from './bounty-view-model';

/**
 * # Bloque «Sugerencias» de M2 › Bounties (§BOUNTY-SUGERENCIAS §4)
 *
 * Solo sugiere. Tiene su propia petición (la lista de abajo no lo espera) y trae TODAS las filas:
 * se pintan 20 y «Ver más» enseña otras 20 sin volver a pedir (criterio 13).
 * ⛔ Ninguna cifra de dinero se calcula aquí; ⛔ ningún dato de clientes, solo los conteos del servidor.
 */
export const BOUNTY_SUGGESTIONS_KEY = ['admin-bounty-suggestions'] as const;
export const SUGGESTIONS_STEP = 20;

export function BountySuggestions() {
  const t = useTranslations('admin.m2.bounties.suggestions');
  const tRoot = useTranslations();
  const getError = useErrorMessage('operator');
  const [visible, setVisible] = useState(SUGGESTIONS_STEP);

  const query = useQuery<BountySuggestionsResponse>({
    queryKey: BOUNTY_SUGGESTIONS_KEY,
    queryFn: () => getBountySuggestions(),
    // Sin relecturas por su cuenta: las filas no deben cambiar bajo la mano del dueño.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const data = query.isError ? undefined : query.data;
  const rows = data?.rows ?? [];
  const hidden = Math.max(0, rows.length - visible);
  const skipped = data?.skipped;
  const anySkipped = !!skipped && skipped.noMarket + skipped.ruleAboveMarket + skipped.manualBuyPrice > 0;

  return (
    <section aria-labelledby="bounty-suggestions-title" className="flex flex-col gap-4 border-y border-border-strong py-6">
      <div className="flex flex-col gap-2">
        <h2 id="bounty-suggestions-title" className="font-serif text-2xl text-text">
          {t('title')}
        </h2>
        <p className="max-w-3xl text-sm leading-relaxed text-muted">{t('lead')}</p>
      </div>

      {data?.sources.sales === 'error' && (
        <Banner variant="warning" role="status">{t('salesError')}</Banner>
      )}
      {(data?.sources.wishlist === 'error' || data?.sources.search === 'error') && (
        <Banner variant="warning" role="status">{t('demandError')}</Banner>
      )}
      {data?.sources.search === 'off' && (
        <Banner variant="warning" role="status">{t('searchOff')}</Banner>
      )}

      {query.isError && (
        <Banner
          variant="danger"
          role="alert"
          title={t('loadError')}
          action={
            <Button size="sm" variant="secondary" loading={query.isFetching} onClick={() => void query.refetch()}>
              {tRoot('common.retry')}
            </Button>
          }
        >
          {getError(query.error)}
        </Banner>
      )}

      {query.isLoading && (
        <div className="flex flex-col gap-2" aria-busy data-testid="suggestions-loading">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      )}

      {data && rows.length === 0 && <p className="text-sm text-text">{t('empty')}</p>}

      {rows.length > 0 && (
        <ul aria-labelledby="bounty-suggestions-title" className="flex flex-col">
          {rows.slice(0, visible).map((row) => (
            <SuggestionRow
              key={bountyRowKey(row)}
              row={row}
              salesDays={data!.salesWindowDays}
              searchDays={data!.searchWindowDays}
            />
          ))}
        </ul>
      )}

      {hidden > 0 && (
        <div>
          <Button size="sm" variant="secondary" onClick={() => setVisible((v) => v + SUGGESTIONS_STEP)}>
            {t('showMore', { count: hidden })}
          </Button>
        </div>
      )}

      {anySkipped && <p className="text-xs text-muted">{t('skipped', skipped)}</p>}
    </section>
  );
}

interface SuggestionRowProps {
  row: BountySuggestionRowDTO;
  salesDays: number;
  searchDays: number | null;
}

function SuggestionRow({ row, salesDays, searchDays }: SuggestionRowProps) {
  const t = useTranslations('admin.m2.bounties.suggestions');
  const locale = useLocale() as AppLocale;
  const money = (cents: number) => formatMoneyCents(cents, locale);
  const date = row.marketCapturedDate ? formatDate(row.marketCapturedDate, locale) : '';

  const reasons = [
    t('sold', { count: row.soldPieces, days: salesDays }),
    t('onHand', { count: row.onHandQty }),
    row.wishlistCustomers > 0 ? t('wishlist', { count: row.wishlistCustomers }) : null,
    row.searchPeople > 0 && searchDays != null ? t('searched', { count: row.searchPeople, days: searchDays }) : null,
  ].filter((x): x is string => x !== null);

  return (
    <li className="flex flex-col gap-2 border-b border-border py-4" data-testid="bounty-suggestion">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-serif text-base text-text">
          <span lang="en">{row.name}</span>
        </p>
        <p className="text-xs text-muted">
          <span lang="en">{row.setName}</span> · {row.number}
        </p>
        <FinishMark finish={row.finish} band={false} />
        <p className="text-sm text-text">{reasons.join(' · ')}</p>
        {/* Sin fecha se omite el paréntesis (§4). */}
        <p className="font-mono text-xs tabular-nums text-muted">
          {t('prices', {
            rate: money(row.curveQuoteCents),
            market: money(row.marketCents),
            price: money(row.suggestedPriceCents),
            date,
          }).replace(' ()', '')}
        </p>
      </div>
    </li>
  );
}
