'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { BUYLIST_QUOTE_BATCH_MAX, batchQuote, listBuylistSets, searchBuylistCards } from '@/lib/api';
import type { BuylistQuoteItemDTO, BuylistSetDTO, CardDTO, Finish, MasterSetSummaryDTO, MasterSetVariantDTO } from '@/types/contract';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import { displayFinishesOf } from '@/lib/finish';
import { composeVariantQuote } from '@/lib/api/buylist-variant-quote';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { setRateLimitWait, useRateLimitWaitUntil, withRateLimitRetry } from '@/lib/api/rate-limit-retry';
import { displaySetCode } from '@/lib/setCode';
import { QuoterRowAdd, type RowFinishQuote, type RowSell } from './QuoterRowAdd';

/** §BUYLIST-BUSCAR-CARTA BC-2/BC-3: mínimo de letras, espera sin teclear y tope de filas. */
export const CARD_SEARCH_MIN_CHARS = 3;
export const CARD_SEARCH_DEBOUNCE_MS = 350;
export const CARD_SEARCH_LIMIT = 8;
export const CARD_SEARCH_MAX_CHARS = 60;
const WAIT_KEY = 'quoter-card-search';
const QUOTE_WAIT_KEY = 'quoter-card-search-quote';
const QUOTE_STALE_MS = 5 * 60_000;
const SETS_KEY = ['buylist-sets'] as const;
const SETS_STALE_MS = 10 * 60_000;

/** Lo único que se lee de cada cotización (BC-12): el estado y el importe tal cual vienen del servidor. */
export interface RowQuote {
  status: string;
  cents: number | null;
  /** Solo lo llena `fetchRowQuotes`: el acabado y la cotización completa del helper del binder (para el botón «Agregar»). */
  finish?: Finish;
  quote?: NonNullable<MasterSetVariantDTO['quote']>;
}
export type RowPrice =
  | { kind: 'none' }
  | { kind: 'single'; cents: number }
  | { kind: 'from'; cents: number };

/** BC-12: de los acabados cotizados (status cotizada y centavos > 0) toma el MENOR; sin ninguno ⇒ none. */
export function rowPriceOf(quotes: RowQuote[] | undefined): RowPrice {
  const paid = (quotes ?? [])
    .filter((q) => q.status === 'cotizada' && q.cents != null && q.cents > 0)
    .map((q) => q.cents as number);
  if (paid.length === 0) return { kind: 'none' };
  const min = Math.min(...paid);
  return paid.every((c) => c === min) ? { kind: 'single', cents: min } : { kind: 'from', cents: min };
}

/** Una cotización NM por acabado mostrado, ≤50 por petición y EN SERIE; cada una la compone el helper del binder. */
async function fetchRowQuotes(
  cards: CardDTO[],
  signal: AbortSignal,
): Promise<Record<string, RowQuote[]>> {
  const items: BuylistQuoteItemDTO[] = [];
  for (const c of cards) {
    for (const f of displayFinishesOf(c)) {
      items.push({ cardId: c.id, productType: 'raw', rawCondition: 'NM', finish: f });
    }
  }
  const out: Record<string, RowQuote[]> = {};
  for (let i = 0; i < items.length; i += BUYLIST_QUOTE_BATCH_MAX) {
    signal.throwIfAborted();
    const chunk = items.slice(i, i + BUYLIST_QUOTE_BATCH_MAX);
    const res = await withRateLimitRetry(() => batchQuote(chunk), {
      signal,
      onWait: (until) => setRateLimitWait(QUOTE_WAIT_KEY, until),
    });
    for (const r of res.results) {
      const quote = composeVariantQuote(r);
      const item = chunk[r.index];
      if (!item || !quote) continue;
      (out[item.cardId] ??= []).push({ status: quote.status, cents: quote.quotedPriceCents, finish: item.finish, quote });
    }
  }
  return out;
}

/** Resumen de set del cotizador a partir de `GET /buylist/sets` (misma forma que usa el índice). */
export function toQuoterSetSummary(s: BuylistSetDTO): MasterSetSummaryDTO {
  return {
    setId: s.id,
    name: s.name,
    series: s.series,
    releaseDate: s.releaseDate,
    year: s.year,
    // Sin `?? null` a propósito (DT-Gd): si el contrato pierde estos campos, esto deja de compilar.
    logoUrl: s.logoUrl,
    ptcgoCode: s.ptcgoCode,
    catalogCardCount: 0,
    distinctCardsOwned: 0,
    completionPct: null,
    totalPieces: 0,
    catalogVariantCount: 0,
    distinctVariantsOwned: 0,
    variantCompletionPct: null,
  };
}

/** Lista de sets del cotizador, compartida por el índice y este grupo (una sola petición cacheada). */
export function fetchQuoterSets(qc: ReturnType<typeof useQueryClient>): Promise<BuylistSetDTO[]> {
  return qc.fetchQuery({ queryKey: SETS_KEY, queryFn: listBuylistSets, staleTime: SETS_STALE_MS });
}

interface Props {
  /** Texto tal cual lo teclea la persona. */
  q: string;
  /** Mismo `onOpenSet` de la cuadrícula; el 2.º argumento rellena «Buscar carta» del binder. */
  onOpenSet: (set: MasterSetSummaryDTO, initialCardFilter?: string) => void;
  /** Estado de la búsqueda de cartas para que el índice decida si muestra su vacío de sets. */
  onStatus?: (status: QuoterCardStatus) => void;
  /** El índice ya muestra su vacío único (0 sets y 0 cartas): este grupo no repite el aviso. */
  hideWhenEmpty?: boolean;
  /** §BUYLIST-AGREGAR-FILA: si viene, cada acabado cotizado lleva su botón «Agregar» (AF-1..AF-8). Sin él, fila de solo lectura. */
  sell?: RowSell;
}

/** idle = <3 letras o error; loading = escribiendo/cargando; has = ≥1 carta; none = terminó sin cartas. */
export type QuoterCardStatus = 'idle' | 'loading' | 'has' | 'none';

/**
 * Grupo «Cartas» del primer buscador de Compra. Muestra el precio de Compra (BC-12) y, con `sell`, deja añadir a la
 * lista desde la fila (AF-1..AF-8, dueño 2026-12-18). Tocar el resto de la fila abre el binder del set con el filtro puesto.
 */
export function QuoterCardSearch({ q, onOpenSet, onStatus, hideWhenEmpty, sell }: Props) {
  const t = useTranslations('masterSet');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const term = q.trim();
  const debounced = useDebouncedValue(term, CARD_SEARCH_DEBOUNCE_MS);
  // Con menos de 3 letras no se pide nada; y mientras se teclea (término ≠ debounced) tampoco.
  const active = term.length >= CARD_SEARCH_MIN_CHARS && debounced === term;
  const waitUntil = useRateLimitWaitUntil(WAIT_KEY);

  const sets = useQuery({
    queryKey: SETS_KEY,
    queryFn: listBuylistSets,
    staleTime: SETS_STALE_MS,
    enabled: active,
  });
  const cards = useQuery({
    queryKey: ['buylist-card-search', debounced],
    queryFn: ({ signal }) =>
      withRateLimitRetry(
        () => searchBuylistCards({ q: debounced, page: 1, pageSize: CARD_SEARCH_LIMIT }, { signal }),
        { signal, onWait: (until) => setRateLimitWait(WAIT_KEY, until) },
      ),
    enabled: active,
    staleTime: SETS_STALE_MS,
    retry: false,
  });

  const rowIds = (cards.data?.data ?? []).slice(0, CARD_SEARCH_LIMIT);
  const quoteWait = useRateLimitWaitUntil(QUOTE_WAIT_KEY);
  // 2.ª petición: solo con la 1.ª resuelta (y viva: si cambia el texto, la clave cambia y react-query la aborta).
  const prices = useQuery({
    queryKey: ['buylist-card-search-price', debounced, rowIds.map((c) => c.id).join(',')],
    queryFn: ({ signal }) => fetchRowQuotes(rowIds, signal),
    enabled: active && cards.isSuccess && rowIds.length > 0,
    staleTime: QUOTE_STALE_MS,
    retry: false,
  });

  const short = term.length < CARD_SEARCH_MIN_CHARS;
  const rows: { card: CardDTO; set: BuylistSetDTO }[] = [];
  for (const card of cards.data?.data ?? []) {
    // BC-7 (vigente): salen TODAS las que casan, también las sin precio. BC-6: set ausente de /buylist/sets no sale.
    const set = (sets.data ?? []).find((s) => s.id === card.setId || s.partSetIds?.includes(card.setId));
    if (!set) continue;
    rows.push({ card, set });
  }
  const visible = rows.slice(0, CARD_SEARCH_LIMIT);
  const pending = !active || cards.isLoading || (cards.isSuccess && sets.isLoading);
  const status: QuoterCardStatus = short || cards.isError || sets.isError
    ? 'idle'
    : pending ? 'loading' : visible.length > 0 ? 'has' : 'none';
  useEffect(() => {
    onStatus?.(status);
  }, [status, onStatus]);

  if (short || (hideWhenEmpty && status === 'none')) return null;

  return (
    <section aria-labelledby="quoter-card-search-title" className="flex flex-col gap-2">
      <h3 id="quoter-card-search-title" className="eyebrow">
        {t('cardSearchTitle')}
      </h3>
      {pending && !cards.isError && (
        <p role="status" className="text-sm text-muted">
          {t('cardSearchLoading')}
        </p>
      )}
      {waitUntil != null && <RateLimitNotice until={waitUntil} />}
      {cards.isError && waitUntil == null && (
        <p role="alert" className="text-sm text-accent">
          {t('cardSearchError')}
        </p>
      )}
      {!pending && cards.isSuccess && !sets.isError && visible.length === 0 && (
        <p role="status" className="text-sm text-muted">
          {t('cardSearchEmpty')}
        </p>
      )}
      {visible.length > 0 && (
        <ul className="flex flex-col divide-y divide-border border-y border-border">
          {visible.map(({ card, set }) => {
            const priceState: 'loading' | 'ready' | 'none' =
              prices.isError || quoteWait != null ? 'none' : prices.isSuccess ? 'ready' : 'loading';
            const price = priceState === 'ready' ? rowPriceOf(prices.data?.[card.id]) : { kind: 'none' as const };
            const priceText =
              priceState === 'loading'
                ? null
                : price.kind === 'none'
                  ? t('cardNoPrice')
                  : t(price.kind === 'from' ? 'cardBuyFrom' : 'cardBuyPrice', {
                      price: formatMoneyCents(price.cents, locale),
                    });
            const label = t('cardSearchOpen', { name: card.name, number: card.number, set: set.name });
            const addable: RowFinishQuote[] = priceState !== 'ready' ? [] : (prices.data?.[card.id] ?? [])
              .filter((r): r is RowQuote & { finish: Finish; quote: NonNullable<RowQuote['quote']> } =>
                r.finish != null && r.quote != null && r.status === 'cotizada' && r.cents != null && r.cents > 0)
              .map((r) => ({ finish: r.finish, quote: r.quote }));
            return (
            <li key={card.id}>
              <button
                type="button"
                data-testid="card-search-row"
                aria-label={priceText ? `${label}. ${priceText}` : label}
                aria-busy={priceText == null}
                onClick={() =>
                  onOpenSet(toQuoterSetSummary(set), (card.number || card.name).trim())
                }
                className="flex min-h-[44px] w-full items-center gap-3 py-2 text-left"
              >
                {card.imageSmallUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={card.imageSmallUrl}
                    alt=""
                    loading="lazy"
                    className="h-14 w-10 shrink-0 bg-surface-2 object-cover"
                  />
                ) : (
                  <span
                    aria-hidden
                    className="flex h-14 w-10 shrink-0 items-center justify-center bg-surface-2 text-center font-mono text-[9px] uppercase text-muted"
                  >
                    {t('cardSearchNoImage')}
                  </span>
                )}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span lang="en" className="font-serif text-base leading-tight">
                    {card.name}
                  </span>
                  <span className="font-mono text-[11px] uppercase tracking-label text-muted">
                    #{card.number}
                  </span>
                  <span lang="en" className="text-xs text-muted">
                    {set.name}
                    {displaySetCode(card.setPtcgoCode ?? set.ptcgoCode) && (
                      <span lang="en" className="ml-2 font-mono text-[11px] tracking-label">
                        {displaySetCode(card.setPtcgoCode ?? set.ptcgoCode)}
                      </span>
                    )}
                  </span>
                  <span
                    data-testid="card-search-price"
                    className="min-h-[20px] text-sm font-bold leading-tight"
                    aria-hidden
                  >
                    {priceText ?? '…'}
                  </span>
                </span>
              </button>
              {sell && addable.length > 0 && (
                <QuoterRowAdd
                  card={card}
                  setPtcgoCode={card.setPtcgoCode ?? set.ptcgoCode ?? null}
                  finishes={addable}
                  sell={sell}
                />
              )}
            </li>
            );
          })}
        </ul>
      )}
      {cards.isSuccess && cards.data.total > cards.data.data.length && (
        <p className="text-sm text-muted">{t('cardSearchMore')}</p>
      )}
    </section>
  );
}

function RateLimitNotice({ until }: { until: number }) {
  const t = useTranslations('masterSet');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(1, Math.ceil((until - now) / 1000));
  return (
    <p role="status" className="text-sm text-muted">
      {t('cardSearchRateLimit', { seconds: left })}
    </p>
  );
}
