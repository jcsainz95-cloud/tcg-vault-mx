'use client';

import { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { listBuylistSets, searchBuylistCards } from '@/lib/api';
import { CARD_SEARCH_MAX } from '@/lib/card-search';
import { FolioHint } from '@/components/domain/FolioHint';
import { Button } from '@/components/ui/Button';
import { Banner } from '@/components/ui/Banner';
import { cn } from '@/lib/cn';
import type { CardDTO } from '@/types/contract';
import { CostBox, Money, RemoveButton, Stepper, Thumb, VersionControls, type LineActions } from './LineControls';
import { LineExtras } from './LineExtras';
import { usePreview } from './use-preview';
import { totals, type LineView } from './lot';

const PAGE_SIZE = 50;
/** AL-5: el buscador filtra al escribir. */
export const SEARCH_DEBOUNCE_MS = 300;
/** AL-9: la búsqueda que falla se reintenta sola a 2, 5 y 15 s. */
const RETRY_MS = [2000, 5000, 15000];

export interface ArmarStepProps {
  query: string;
  setId: string;
  onQuery: (q: string) => void;
  onSet: (id: string) => void;
  views: LineView[];
  contribution: boolean;
  busy: boolean;
  limitHit: boolean;
  actions: LineActions;
  onTap: (card: CardDTO) => void;
  onCopyFirst: () => void;
  onReview: () => void;
  onAddGraded: () => void;
  onVersionsChanged: (cardId: string) => void;
}

export function ArmarStep(props: ArmarStepProps) {
  const { query, setId, onQuery, onSet, views, contribution, busy, limitHit, actions } = props;
  const t = useTranslations('admin.lot');
  const tm = useTranslations('admin.m1');
  const tc = useTranslations('common');
  const tcs = useTranslations('common.cardSearch');

  const [input, setInput] = useState(query);
  const [search, setSearch] = useState(query.trim());
  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(input.trim());
      onQuery(input);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input]);

  const sets = useQuery({ queryKey: ['buylist-sets'], queryFn: listBuylistSets });
  const hasSearch = setId !== '' || search !== '';
  const results = useInfiniteQuery({
    queryKey: ['m1-cards', setId, search],
    queryFn: ({ pageParam }) => searchBuylistCards({ setId: setId || undefined, q: search || undefined, page: pageParam, pageSize: PAGE_SIZE }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
    enabled: hasSearch,
    retry: RETRY_MS.length,
    retryDelay: (n) => RETRY_MS[n] ?? RETRY_MS[RETRY_MS.length - 1],
  });
  const cards: CardDTO[] = useMemo(() => results.data?.pages.flatMap((p) => p.data) ?? [], [results.data]);
  const total = results.data?.pages[0]?.total ?? 0;
  const stock = usePreview(
    cards.map((c) => c.id),
    'stock',
  );

  const copies = new Map<string, number>();
  for (const v of views) copies.set(v.line.card.id, (copies.get(v.line.card.id) ?? 0) + v.line.qty);
  const sum = totals(views);
  const empty = views.length === 0;

  return (
    <div className="flex flex-col gap-6 [@container_(min-width:860px)]:flex-row [@container_(min-width:860px)]:items-start">
      <section aria-label={t('search')} className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-3 [@container_(min-width:860px)]:flex-row">
          <input
            type="search"
            aria-label={t('search')}
            placeholder={t('searchPlaceholder')}
            maxLength={CARD_SEARCH_MAX}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="min-h-11 min-w-0 flex-1 border-b border-border-strong bg-transparent text-base text-text placeholder:text-muted focus-visible:shadow-focus focus-visible:outline-none"
          />
          <select
            aria-label={t('set')}
            value={setId}
            onChange={(e) => onSet(e.target.value)}
            className="min-h-11 border-b border-border-strong bg-transparent text-sm text-text focus-visible:shadow-focus focus-visible:outline-none [@container_(min-width:860px)]:w-56"
          >
            <option value="">{tm('allSets')}</option>
            {(sets.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.year ? `${s.name} (${s.year})` : s.name}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-muted">
          {t('tapHelp')}{' '}
          <button type="button" onClick={props.onAddGraded} className="min-h-11 text-text underline underline-offset-4 hover:text-accent focus-visible:shadow-focus focus-visible:outline-none">
            {t('addGraded')}
          </button>
        </p>
        <FolioHint query={input} />
        {limitHit && (
          <Banner variant="danger" role="alert">
            {t('limit')}
          </Banner>
        )}

        {!hasSearch ? null : results.isLoading ? (
          <ul aria-label={tc('loading')} aria-busy="true" className="grid grid-cols-[repeat(auto-fill,minmax(98px,1fr))] gap-3 [@container_(min-width:860px)]:grid-cols-[repeat(auto-fill,minmax(128px,1fr))]">
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="aspect-[63/88] animate-pulse bg-surface-2 motion-reduce:animate-none" />
            ))}
          </ul>
        ) : results.isError ? (
          <Banner variant="danger" role="alert" action={<Button size="sm" variant="secondary" onClick={() => void results.refetch()}>{tc('retry')}</Button>}>
            {t('searchError')}
          </Banner>
        ) : cards.length === 0 ? (
          <p className="text-sm text-muted">
            {tcs('lead')} {tcs('tip')}
          </p>
        ) : (
          <>
            <ul aria-label={tm('searchResults')} className="grid grid-cols-[repeat(auto-fill,minmax(98px,1fr))] gap-3 [@container_(min-width:860px)]:grid-cols-[repeat(auto-fill,minmax(128px,1fr))]">
              {cards.map((card) => {
                const n = copies.get(card.id) ?? 0;
                const inStore = stock.cards[card.id]?.inStore;
                const code = [card.setPtcgoCode, card.number].filter(Boolean).join(' ');
                return (
                  <li key={card.id} className="min-w-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => props.onTap(card)}
                      className="relative flex w-full flex-col gap-1 text-left focus-visible:shadow-focus focus-visible:outline-none disabled:opacity-50"
                    >
                      <Thumb src={card.imageSmallUrl} name={card.name} className={cn('w-full', n > 0 && 'outline outline-2 outline-text')} />
                      {n > 0 && (
                        <span className="absolute right-1 top-1 flex h-7 min-w-7 items-center justify-center rounded-full bg-accent px-1 font-mono text-xs font-bold text-on-ink" data-testid="card-badge">
                          {n}
                        </span>
                      )}
                      <span lang="en" className="truncate text-sm font-semibold text-text">
                        {card.name}
                      </span>
                      <span className="truncate font-mono text-[11px] text-muted">{code || card.setName}</span>
                      <span className="font-mono text-[11px] text-muted">{inStore === undefined ? ' ' : t('inStore', { n: inStore })}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted">{tm('resultCount', { shown: cards.length, total })}</p>
              {results.hasNextPage && (
                <Button size="sm" variant="secondary" loading={results.isFetchingNextPage} onClick={() => void results.fetchNextPage()}>
                  {tm('loadMore')}
                </Button>
              )}
            </div>
          </>
        )}
      </section>

      <aside aria-label={t('yourLot')} className="hidden w-[400px] shrink-0 flex-col gap-3 bg-surface-2 p-4 [@container_(min-width:860px)]:flex">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-serif text-lg text-text">{t('yourLot')}</h2>
          <span className="font-mono text-xs text-muted">{t('pieces', { count: sum.pieces })}</span>
        </div>
        {empty ? (
          <p className="text-sm text-muted">{t('emptyLot')}</p>
        ) : (
          <ul className="flex max-h-[520px] flex-col gap-3 overflow-y-auto">
            {views.map((v) => (
              <li key={v.line.id} aria-label={v.line.card.name} className="flex gap-2 border-b border-border pb-3">
                <Thumb src={v.line.card.imageSmallUrl} name={v.line.card.name} />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <span lang="en" className="min-w-0 truncate text-sm font-semibold text-text">
                      {v.line.card.name}
                    </span>
                    <RemoveButton view={v} actions={actions} disabled={busy} />
                  </div>
                  <VersionControls view={v} actions={actions} disabled={busy} />
                  <div className="flex flex-wrap items-start gap-3">
                    <Stepper view={v} actions={actions} disabled={busy} />
                    <div className="min-w-32 flex-1">
                      <CostBox view={v} actions={actions} disabled={busy} contribution={contribution} />
                    </div>
                  </div>
                  <LineExtras view={v} actions={actions} disabled={busy} onVersionsChanged={props.onVersionsChanged} />
                </div>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          disabled={empty || busy || contribution}
          onClick={props.onCopyFirst}
          className="min-h-11 self-start text-sm text-text underline underline-offset-4 hover:text-accent focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t('copyFirstCost')}
        </button>
        <p className="flex items-baseline justify-between gap-2 text-sm">
          <span>{t('paidTotal')}</span>
          {contribution ? <span>—</span> : <Money cents={sum.paid} />}
        </p>
        <Button className="w-full" disabled={empty} onClick={props.onReview}>
          {t('reviewCta', { count: sum.pieces })}
        </Button>
      </aside>

      <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 border-t border-border-strong bg-bg py-3 [@container_(min-width:860px)]:hidden" data-testid="lot-bar">
        <span className="text-sm text-text">
          {t('pieces', { count: sum.pieces })}
          {!contribution && (
            <>
              {' · '}
              <Money cents={sum.paid} />
            </>
          )}
        </span>
        <Button className="min-h-12" disabled={empty} onClick={props.onReview}>
          {t('review')}
        </Button>
      </div>
    </div>
  );
}
