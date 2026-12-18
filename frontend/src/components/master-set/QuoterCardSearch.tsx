'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { listBuylistSets, searchBuylistCards } from '@/lib/api';
import type { BuylistSetDTO, CardDTO, MasterSetSummaryDTO } from '@/types/contract';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { setRateLimitWait, useRateLimitWaitUntil, withRateLimitRetry } from '@/lib/api/rate-limit-retry';
import { displaySetCode } from '@/lib/setCode';

/** §BUYLIST-BUSCAR-CARTA BC-2/BC-3: mínimo de letras, espera sin teclear y tope de filas. */
export const CARD_SEARCH_MIN_CHARS = 3;
export const CARD_SEARCH_DEBOUNCE_MS = 350;
export const CARD_SEARCH_LIMIT = 8;
export const CARD_SEARCH_MAX_CHARS = 60;
const WAIT_KEY = 'quoter-card-search';
const SETS_KEY = ['buylist-sets'] as const;
const SETS_STALE_MS = 10 * 60_000;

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
}

/** idle = <3 letras o error; loading = escribiendo/cargando; has = ≥1 carta; none = terminó sin cartas. */
export type QuoterCardStatus = 'idle' | 'loading' | 'has' | 'none';

/**
 * Grupo «Cartas» del primer buscador de Compra. Solo busca; NO muestra precio ni añade a la lista:
 * al tocar una fila abre el binder del set con el filtro puesto y ahí viven selector y «Agregar».
 */
export function QuoterCardSearch({ q, onOpenSet, onStatus, hideWhenEmpty }: Props) {
  const t = useTranslations('masterSet');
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
          {visible.map(({ card, set }) => (
            <li key={card.id}>
              <button
                type="button"
                data-testid="card-search-row"
                aria-label={t('cardSearchOpen', {
                  name: card.name,
                  number: card.number,
                  set: set.name,
                })}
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
                </span>
              </button>
            </li>
          ))}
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
