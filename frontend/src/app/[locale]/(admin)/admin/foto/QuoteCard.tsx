'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Select } from '@/components/ui/Select';
import { formatMoneyCents } from '@/lib/format';
import { FINISH_ORDER } from '@/lib/finish';
import { useFinishLabel } from '@/lib/finish-label';
import type { AppLocale } from '@/i18n/routing';
import type { Finish } from '@/types/contract';
import { quotePhoto, type PhotoCandidate } from '@/lib/api/photo';
import { patternChoiceRequired, patternOptionsOf, patternProductId, reverseNormalOffered } from '@/lib/photo/versions';
import { versionStock, withCount } from '@/lib/photo/stock';
import { StockLine } from './StockLine';
import { asApiError } from '@/lib/api-client';
import { PatternField } from '@/components/domain/PatternField';
import type { Shot } from '@/lib/photo/use-photo-shots';
import { statusKey, CandidateSummary, NonReadyBody, ShotShell } from './ShotParts';

interface Props {
  shot: Shot;
  isSuperAdmin: boolean;
  online: boolean;
  onRetake: () => void;
  onChoose: (c: PhotoCandidate) => void;
  onToggleManual: (on: boolean) => void;
  onRemove: () => void;
  /** §FOTO-STOCK: copias que se cotizan de esta carta en la tanda (1 por tarjeta). */
  requested?: number;
}

/**
 * Tarjeta del COTIZADOR (FT-9..FT-11): solo calculadora. Sin botón de compra, sin vendedor, sin lote, sin escrituras.
 * La oferta es la que devuelve el servidor (el cliente no calcula); el operador ve solo la oferta final.
 */
export function QuoteCard({ shot, isSuperAdmin, online, onRetake, onChoose, onToggleManual, onRemove, requested }: Props) {
  const t = useTranslations('admin.photo.quote');
  const tc = useTranslations('admin.photo.card');
  const tp = useTranslations('pattern');
  const ts = useTranslations('admin.photo.status');
  const tf = useTranslations('admin.photo.fields');
  const locale = useLocale() as AppLocale;
  const fl = useFinishLabel();
  const c = shot.chosen;
  const [language, setLanguage] = useState<string | null>(null);
  const [finish, setFinish] = useState<Finish | null>(null);
  const [grade, setGrade] = useState<string | null>(null);
  // §BALL: `undefined` = sin elegir (no se cotiza), `null` = reverse normal, código = esa versión.
  const [pattern, setPattern] = useState<string | null | undefined>(undefined);

  const lang = language ?? (c?.language === 'es' ? 'es' : 'en');
  const fin = finish ?? c?.finish ?? 'normal';
  const gradeValue = grade ?? c?.gradeValue ?? undefined;
  const needsPattern = !!c && patternChoiceRequired(c, fin);
  const patternPending = needsPattern && pattern === undefined;

  const quote = useQuery({
    queryKey: ['photo-quote', shot.id, c?.cardId ?? c?.sealedProductId, lang, fin, gradeValue, needsPattern ? pattern ?? '' : 'n/a'],
    enabled: !!c && online && shot.status === 'ready' && !patternPending,
    queryFn: () => {
      const base = {
        // §BALL-2: un patrón se cotiza por su `cardProductId`; nunca se manda `pattern` (el servidor lo descarta y cotizaría la reverse normal).
        sealedProductId: c!.sealedProductId, finish: fin, language: lang, condition: 'NM' as const,
        cardProductId: needsPattern && typeof pattern === 'string' ? patternProductId(c!, pattern) : c!.cardProductId,
        gradingCompany: c!.gradingCompany ?? undefined, gradeValue,
      };
      // Patrón sin producto conocido: no se cotiza (sería la reverse normal con otro nombre).
      if (needsPattern && typeof pattern === 'string' && base.cardProductId === undefined) return Promise.reject(new Error('pattern product unknown'));
      // §FOTO: `cardId` obligatorio solo si kind='single'.
      if (c!.kind === 'single') {
        if (!c!.cardId) return Promise.reject(new Error('cardId required for single'));
        return quotePhoto({ ...base, kind: 'single', cardId: c!.cardId });
      }
      // slab/sellado no llevan `cardId` (contrato): ni aunque el candidato lo traiga.
      return quotePhoto({ ...base, kind: c!.kind });
    },
    retry: false,
  });

  if (shot.status !== 'ready' || !c) {
    return (
      <ShotShell shot={shot} tone="quote" statusLabel={ts(statusKey(shot))} onRemove={onRemove}>
        <NonReadyBody shot={shot} onRetake={onRetake} onChoose={onChoose} onManual={onChoose} onToggleManual={onToggleManual} />
      </ShotShell>
    );
  }

  const q = quote.data;
  return (
    <ShotShell shot={shot} tone="quote" statusLabel={ts('quote')} onRemove={onRemove}>
      <CandidateSummary c={c} />
      <StockLine c={c} requested={requested ?? 1} />
      {c.kind === 'single' && (
        <div className="grid grid-cols-2 gap-3">
          <Select label={tf('language')} value={lang} onChange={(e) => setLanguage(e.target.value)} options={[{ value: 'en', label: withCount(tf('versionEn'), versionStock(c, (v) => v.language === 'en')) }, { value: 'es', label: withCount(tf('versionEs'), versionStock(c, (v) => v.language === 'es')) }]} />
          <Select label={tf('finish')} value={fin} onChange={(e) => setFinish(e.target.value as Finish)} options={FINISH_ORDER.map((f) => ({ value: f, label: withCount(fl(f) ?? f, versionStock(c, (v) => v.language === lang && v.finish === f)) }))} />
        </div>
      )}
      {needsPattern && c && (
        <PatternField options={patternOptionsOf(c)} allowNormal={reverseNormalOffered(c)} value={pattern} onChange={setPattern} showRequired={patternPending} />
      )}
      {c.kind === 'slab' && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="eyebrow">{tf('grade')}</span>
          <input value={gradeValue ?? ''} maxLength={4} onChange={(e) => setGrade(e.target.value)} className="min-h-[44px] border border-border-control bg-bg px-2" />
        </label>
      )}
      {c.kind === 'single' && <p className="font-mono text-xs uppercase tracking-wide text-muted">{tf('conditionNm')}</p>}

      <div aria-live="polite" data-testid="quote-result" className="border-t-2 border-quote pt-3">
        {!online ? (
          <p className="text-sm text-muted">{tc('noSignal')}</p>
        ) : quote.isLoading ? (
          <p className="text-sm text-muted">{t('calculating')}</p>
        ) : quote.isError ? (
          <p role="alert" className="text-sm text-accent">{asApiError(quote.error)?.code === 'PATTERN_CHOICE_REQUIRED' ? tp('serverRequired') : t('error')}</p>
        ) : q?.status === 'offer' && q.offerCents !== null ? (
          <>
            <p className="font-mono text-xs uppercase tracking-wide text-quote">{t('offerLabel')}</p>
            <p className="font-serif text-3xl" data-testid="offer">{t('offer', { amount: formatMoneyCents(q.offerCents, locale) })}</p>
          </>
        ) : q?.status === 'pending_price' ? (
          <p className="font-medium" data-testid="offer-none">{t('pending')}</p>
        ) : q ? (
          <p className="font-medium" data-testid="offer-none">{q.reason === 'not_bought' ? t('notBought') : t('noOffer')}</p>
        ) : null}

        {isSuperAdmin && q?.trace && (
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 font-mono text-xs" data-testid="trace">
            <dt className="text-muted">{t('traceMarket')}</dt>
            <dd>{formatMoneyCents(q.trace.marketMxnCents, locale)}</dd>
            <dt className="text-muted">{t('traceLanguage', { pct: q.trace.languagePenalty.pct })}</dt>
            <dd>{formatMoneyCents(q.trace.languagePenalty.cents, locale)}</dd>
            <dt className="text-muted">{t('traceAdjusted')}</dt>
            <dd>{formatMoneyCents(q.trace.adjustedMarketCents, locale)}</dd>
            <dt className="text-muted">{t('traceCurve', { pct: q.trace.curvePct })}</dt>
            <dd>{formatMoneyCents(q.trace.finalOfferCents, locale)}</dd>
          </dl>
        )}
      </div>
    </ShotShell>
  );
}
