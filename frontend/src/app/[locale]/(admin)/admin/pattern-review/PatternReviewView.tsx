'use client';

import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { SuperAdminOnly } from '@/components/domain/SuperAdminOnly';
import { usePatternLabel } from '@/components/domain/PatternText';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { QueryState } from '@/components/ui/QueryState';
import { Select } from '@/components/ui/Select';
import { asApiError } from '@/lib/api-client';
import { getPatternReview, setItemPattern } from '@/lib/api/pattern-review';
import { formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import type { PatternReviewItemDTO, PatternReviewOptionDTO, SetItemPatternResponse } from '@/types/contract';

const KEY = ['admin-pattern-review'] as const;
/** Códigos del servidor con mensaje propio (es/en); cualquier otro cae a «Intenta de nuevo». */
const KNOWN_ERRORS = ['STALE', 'ITEM_LOCKED', 'CUSTOMER_PIECE', 'PATTERN_NOT_FOUND', 'NO_TARGET_PRICE', 'USE_REVERT', 'NOTHING_TO_REVERT'];

/** Lo que el dueño eligió para una pieza: un patrón o «reverse normal» (`option: null`). */
interface Pending {
  item: PatternReviewItemDTO;
  option: PatternReviewOptionDTO | null;
}

/**
 * §BALL (`API_CONTRACT_BALL.md` §5) — «Revisión de versiones»: las piezas de sets con versiones Poké Ball, Master Ball… que se
 * cargaron como reverse u «Holofoil». **Solo súper-admin** (el operador no ve dinero ni esta pantalla). Nada cambia solo: cada
 * botón abre una confirmación y, al aceptar, el servidor reclasifica la pieza y devuelve su precio nuevo (se muestra tal cual;
 * ⛔ el navegador no calcula precios). Una columna a 390 px; botones de 44 px.
 */
export function PatternReviewView() {
  const t = useTranslations('pattern.review');
  const tm = useTranslations('admin.modules');
  return (
    <SuperAdminOnly>
      <div className="flex flex-col gap-5" data-testid="pattern-review">
        <header className="flex flex-col gap-1">
          <h1 className="font-serif text-3xl text-text">{tm('patternReview')}</h1>
          <p className="text-sm text-muted">{t('intro')}</p>
        </header>
        <ReviewList />
      </div>
    </SuperAdminOnly>
  );
}

function ReviewList() {
  const t = useTranslations('pattern.review');
  const patternName = usePatternLabel();
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const [setCode, setSetCode] = useState('');
  const [pattern, setPattern] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  // `undo`: lo que hace falta para «Deshacer» (I1): la pieza y el producto en el que quedó (`null` si solo se marcó).
  const [result, setResult] = useState<{ tone: 'success' | 'danger'; text: string; undo?: { itemId: string; expected: number | null } } | null>(null);

  const list = useInfiniteQuery({
    queryKey: [...KEY, setCode, pattern],
    queryFn: ({ pageParam }) => getPatternReview({ setCode: setCode || undefined, pattern: pattern || undefined, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const pages = list.data?.pages ?? [];
  const items = pages.flatMap((p) => p.items);
  const totals = pages[0]?.totals;
  const excluded = pages[0]?.customerOwnedExcluded ?? 0;

  // Filtros: los sets salen de `totals.bySet`; las versiones, de las opciones de lo ya cargado.
  const sets = Object.keys(totals?.bySet ?? {}).sort();
  const knownPatterns = new Map<string, PatternReviewOptionDTO['pattern']>();
  for (const i of items) for (const o of i.options) knownPatterns.set(o.pattern.code, o.pattern);

  const nameOfOption = (o: PatternReviewOptionDTO | null) => (o ? patternName(o.pattern) : t('normalName'));

  const change = useMutation({
    mutationFn: ({ item, option }: Pending) =>
      setItemPattern(item.itemId, {
        pattern: option ? option.pattern.code : null,
        expectedCardProductId: null,
        ...(option ? {} : { confirmNormal: true as const }),
      }),
    onSuccess: (res: SetItemPatternResponse, vars) => {
      const to = nameOfOption(vars.option);
      const text = !vars.option
        ? t(vars.item.finish === 'holofoil' ? 'doneHolofoil' : 'doneNormal', { folio: res.folio })
        : res.unitPriceCents != null
          ? t('done', { folio: res.folio, to, price: formatMoneyCents(res.unitPriceCents, locale) })
          : t('doneNoPrice', { folio: res.folio, to });
      setResult({ tone: 'success', text, undo: { itemId: vars.item.itemId, expected: res.to.cardProductId } });
      setPending(null);
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => {
      const code = asApiError(e)?.code ?? '';
      setResult({ tone: 'danger', text: t(KNOWN_ERRORS.includes(code) ? (`err${code}` as 'errSTALE') : 'errGeneric') });
      setPending(null);
      if (code === 'STALE') void qc.invalidateQueries({ queryKey: KEY });
    },
  });

  // CF-9 / BALL-27: «Deshacer» manda `revert`; el servidor devuelve el acabado original y la pieza vuelve a la lista.
  const undo = useMutation({
    mutationFn: (u: { itemId: string; expected: number | null }) => setItemPattern(u.itemId, { revert: true, expectedCardProductId: u.expected }),
    onSuccess: (res: SetItemPatternResponse) => {
      setResult({ tone: 'success', text: t('doneUndo', { folio: res.folio }) });
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => {
      const code = asApiError(e)?.code ?? '';
      setResult({ tone: 'danger', text: t(KNOWN_ERRORS.includes(code) ? (`err${code}` as 'errSTALE') : 'errGeneric') });
      if (code === 'STALE') void qc.invalidateQueries({ queryKey: KEY });
    },
  });

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Select
          label={t('setFilter')}
          value={setCode}
          onChange={(e) => setSetCode(e.target.value)}
          options={[{ value: '', label: t('allSets') }, ...sets.map((s) => ({ value: s, label: `${s} (${totals?.bySet[s] ?? 0})` }))]}
        />
        <Select
          label={t('patternFilter')}
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          options={[{ value: '', label: t('allPatterns') }, ...[...knownPatterns.values()].map((p) => ({ value: p.code, label: patternName(p) }))]}
        />
      </div>

      {result && (
        <Banner variant={result.tone} role={result.tone === 'danger' ? 'alert' : 'status'} dismissible>
          <span data-testid="review-result">{result.text}</span>
          {result.undo && (
            <Button variant="secondary" className="ml-3" onClick={() => result.undo && undo.mutate(result.undo)} loading={undo.isPending} data-testid="review-undo">
              {t('undo')}
            </Button>
          )}
        </Banner>
      )}

      <QueryState isLoading={list.isLoading} isError={list.isError} error={list.error} onRetry={() => void list.refetch()}>
        <div className="flex flex-col gap-1 font-mono text-xs text-muted">
          <p data-testid="review-total">{t('total', { count: totals?.total ?? 0 })}</p>
          {excluded > 0 && <p>{t('customers', { count: excluded })}</p>}
        </div>
        {items.length === 0 ? (
          <EmptyState title={t('empty')} />
        ) : (
          <ul className="flex flex-col gap-4" data-testid="review-list">
            {items.map((item) => (
              <ReviewRow key={item.itemId} item={item} busy={change.isPending} onPick={(option) => setPending({ item, option })} nameOfOption={nameOfOption} />
            ))}
          </ul>
        )}
        {list.hasNextPage && (
          <Button variant="secondary" onClick={() => void list.fetchNextPage()} loading={list.isFetchingNextPage}>
            {t('more')}
          </Button>
        )}
      </QueryState>

      <Modal
        open={pending !== null}
        onClose={() => !change.isPending && setPending(null)}
        title={pending ? t('confirmTitle', { folio: pending.item.folio }) : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPending(null)} disabled={change.isPending}>
              {t('confirmNo')}
            </Button>
            <Button onClick={() => pending && change.mutate(pending)} loading={change.isPending} data-testid="review-confirm">
              {change.isPending ? t('saving') : t('confirmYes')}
            </Button>
          </>
        }
      >
        {pending && (
          <p data-testid="review-confirm-body">
            {pending.option
              ? t('confirmBody', { name: pending.item.name, to: nameOfOption(pending.option) })
              : t(pending.item.finish === 'holofoil' ? 'confirmBodyHolofoil' : 'confirmBodyNormal', { name: pending.item.name })}
            {pending.option && pending.option.salePriceCents != null && (
              <span className="mt-2 block font-mono text-sm">{t('priceAs', { price: formatMoneyCents(pending.option.salePriceCents, locale) })}</span>
            )}
          </p>
        )}
      </Modal>
    </>
  );
}

function ReviewRow({
  item,
  busy,
  onPick,
  nameOfOption,
}: {
  item: PatternReviewItemDTO;
  busy: boolean;
  onPick: (o: PatternReviewOptionDTO | null) => void;
  nameOfOption: (o: PatternReviewOptionDTO | null) => string;
}) {
  const t = useTranslations('pattern.review');
  const locale = useLocale() as AppLocale;
  return (
    <li className="flex flex-col gap-2 border-t-2 border-text pt-3" data-testid="review-row" data-item-id={item.itemId}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-serif text-xl leading-tight">
          {item.name} <span className="font-mono text-sm text-muted">{item.setCode} {item.number}</span>
        </p>
        <span className="shrink-0 font-mono text-xs text-muted">{item.folio}</span>
      </div>
      <p className="font-mono text-xs text-muted">
        {item.reason === 'disguised_holofoil' ? t('reasonHolofoil') : t('reasonReverse')} · {item.language.toUpperCase()} ·{' '}
        {t('priceToday')}: {item.unitPriceCents != null ? formatMoneyCents(item.unitPriceCents, locale) : t('noPrice')}
      </p>
      <div className="flex flex-col gap-2">
        {item.options.map((o) => (
          <Button key={o.cardProductId} variant="secondary" className="w-full justify-between" disabled={busy} onClick={() => onPick(o)} data-testid="review-option">
            <span>{t('setAs', { name: nameOfOption(o) })}</span>
            <span className="font-mono text-xs">{o.salePriceCents != null ? formatMoneyCents(o.salePriceCents, locale) : t('noPrice')}</span>
          </Button>
        ))}
        {/* «Es Holofoil» siempre sobre una pieza holofoil; «Es normal» solo si la carta TIENE reverse normal (ASC no) y la pieza no es `normal`. */}
        {(item.finish === 'holofoil' || (item.reverseNormal && item.finish !== 'normal')) && (
          <Button variant="ghost" className="w-full" disabled={busy} onClick={() => onPick(null)} data-testid="review-normal">
            {t(item.finish === 'holofoil' ? 'setHolofoil' : 'setNormal')}
          </Button>
        )}
      </div>
    </li>
  );
}
