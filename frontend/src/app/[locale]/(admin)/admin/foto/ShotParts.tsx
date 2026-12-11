'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Loader2, Search, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { searchBuylistCards } from '@/lib/api';
import { CardImage } from '@/components/ui/CardImage';
import { Input } from '@/components/ui/Input';
import { useFinishLabel } from '@/lib/finish-label';
import { primaryFinishOf } from '@/lib/finish';
import { CARD_SEARCH_MAX } from '@/lib/card-search';
import type { PhotoCandidate } from '@/lib/api/photo';
import type { Shot } from '@/lib/photo/use-photo-shots';

export type Tone = 'alta' | 'quote';

/** Marco de una tarjeta de la tira: miniatura, estado en TEXTO (nunca solo color) y «Quitar». */
export function ShotShell({ shot, tone, statusLabel, onRemove, children }: {
  shot: Shot;
  tone: Tone;
  statusLabel: string;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  const t = useTranslations('admin.photo.card');
  return (
    <li
      data-testid="shot-card"
      data-status={shot.status}
      className={cn('flex flex-col gap-3 border-l-4 bg-surface-2 p-3', tone === 'quote' ? 'border-quote' : 'border-accent')}
    >
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- miniatura local (blob:), no pasa por el optimizador */}
        <img src={shot.thumb} alt="" className="h-16 w-12 shrink-0 object-cover" />
        <div className="min-w-0 flex-1">
          <p className="font-mono text-xs uppercase tracking-wide text-muted" data-testid="shot-status">{statusLabel}</p>
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label={t('remove')}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center text-muted hover:text-accent"
        >
          <X size={18} aria-hidden />
        </button>
      </div>
      {children}
    </li>
  );
}

export function CandidateSummary({ c, compact }: { c: PhotoCandidate; compact?: boolean }) {
  const t = useTranslations('admin.photo.card');
  const fl = useFinishLabel();
  return (
    <div className="flex items-start gap-3">
      <div className={cn('shrink-0', compact ? 'w-12' : 'w-16')}>
        <CardImage src={c.imageUrl} alt="" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="break-words font-semibold">{c.name}</p>
        <p className="break-words text-sm text-muted">
          {c.setName}
          {c.number ? ` · ${c.number}` : ''}
        </p>
        <p className="text-xs uppercase tracking-wide text-muted">
          {[c.language.toUpperCase(), fl(c.finish), c.stampType ? t('league') : null, c.gradingCompany ? `${c.gradingCompany} ${c.gradeValue ?? ''}`.trim() : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
    </div>
  );
}

/** «Elegir» (FT-4): 2-3 candidatos, un toque elige. */
export function ChooseList({ candidates, onPick, onNone }: { candidates: PhotoCandidate[]; onPick: (c: PhotoCandidate) => void; onNone: () => void }) {
  const t = useTranslations('admin.photo.card');
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm">{t('chooseLead')}</p>
      <ul className="flex flex-col gap-2">
        {candidates.map((c) => (
          <li key={`${c.rank}-${c.cardId ?? c.sealedProductId ?? c.cert}`}>
            <button
              type="button"
              onClick={() => onPick(c)}
              data-testid="candidate"
              className="w-full border border-border-control bg-bg p-2 text-left hover:border-text focus-visible:shadow-focus"
            >
              <CandidateSummary c={c} compact />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onNone} className="min-h-[44px] self-start text-sm underline">{t('noneOfThese')}</button>
    </div>
  );
}

/** Buscador manual de la tienda dentro de la misma pantalla (FT-4/FT-17). */
export function ManualSearch({ onPick }: { onPick: (c: PhotoCandidate) => void }) {
  const t = useTranslations('admin.photo.card');
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const res = useQuery({
    queryKey: ['photo-manual-search', q],
    queryFn: () => searchBuylistCards({ q, pageSize: 6 }),
    enabled: q.trim().length >= 2,
  });
  return (
    <div className="flex flex-col gap-2" role="search">
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(input.trim());
        }}
      >
        <Input label={t('manualLabel')} className="flex-1" maxLength={CARD_SEARCH_MAX} value={input} onChange={(e) => setInput(e.target.value)} placeholder={t('manualPlaceholder')} />
        <button type="submit" aria-label={t('manualGo')} className="inline-flex h-11 w-11 shrink-0 items-center justify-center border border-text hover:bg-text hover:text-primary-fg">
          <Search size={18} aria-hidden />
        </button>
      </form>
      {res.isFetching && <Loader2 size={16} className="animate-spin" aria-label={t('reading')} />}
      {res.isError && <p role="alert" className="text-sm text-accent">{t('manualError')}</p>}
      {res.data && res.data.data.length === 0 && <p className="text-sm text-muted">{t('manualEmpty')}</p>}
      <ul className="flex flex-col gap-2">
        {res.data?.data.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              data-testid="manual-result"
              className="w-full border border-border-control bg-bg p-2 text-left hover:border-text focus-visible:shadow-focus"
              onClick={() =>
                onPick({
                  rank: 0, kind: 'single', cardId: c.id, name: c.name, setName: c.setName, setCode: c.setPtcgoCode ?? '', number: c.number,
                  language: 'en', finish: primaryFinishOf(c.availableFinishes), stampType: null, imageUrl: c.imageSmallUrl, confidence: 100,
                })
              }
            >
              <CandidateSummary
                compact
                c={{ rank: 0, kind: 'single', name: c.name, setName: c.setName, setCode: '', number: c.number, language: 'en', finish: primaryFinishOf(c.availableFinishes), stampType: null, imageUrl: c.imageSmallUrl, confidence: 100 }}
              />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Cuerpo de los estados sin candidato elegido (comunes a Alta y Cotizar). Devuelve `null` si la tarjeta está «lista». */
export function NonReadyBody({ shot, onRetake, onChoose, onManual, onToggleManual }: {
  shot: Shot;
  onRetake: () => void;
  onChoose: (c: PhotoCandidate) => void;
  onManual: (c: PhotoCandidate) => void;
  onToggleManual: (on: boolean) => void;
}) {
  const t = useTranslations('admin.photo.card');
  const tr = useTranslations('admin.photo.retakeReason');
  const retakeBtn = (
    <button type="button" onClick={onRetake} className="min-h-[44px] border border-text px-4 text-xs uppercase tracking-wide hover:bg-text hover:text-primary-fg">
      {t('retake')}
    </button>
  );
  switch (shot.status) {
    case 'reading':
      return (
        <p className="flex items-center gap-2 text-sm text-muted" role="status">
          <Loader2 size={16} className="animate-spin" aria-hidden /> {t('readingHint')}
        </p>
      );
    case 'queued':
      return (
        <div className="flex flex-col gap-1 text-sm text-muted">
          <p>{t('queuedHint')}</p>
          {shot.dailyCap && <p role="status" className="text-accent" data-testid="daily-cap">{t('dailyCapHint')}</p>}
        </div>
      );
    case 'stuck':
      return (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-accent">{t('stuckHint')}</p>
          {retakeBtn}
        </div>
      );
    case 'retake':
    case 'not_found':
      return (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            {shot.status === 'retake' ? (shot.response?.retakeReason ? tr(shot.response.retakeReason) : t('retakeHint')) : t('notFoundHint')}
          </p>
          <div className="flex flex-wrap gap-2">
            {retakeBtn}
            {!shot.showManual && (
              <button type="button" onClick={() => onToggleManual(true)} className="min-h-[44px] px-2 text-sm underline">{t('searchByHand')}</button>
            )}
          </div>
          {shot.showManual && <ManualSearch onPick={onManual} />}
        </div>
      );
    case 'choose':
      return (
        <>
          <ChooseList candidates={shot.response?.candidates ?? []} onPick={onChoose} onNone={() => onToggleManual(true)} />
          {shot.showManual && <ManualSearch onPick={onManual} />}
        </>
      );
    default:
      return null;
  }
}

export function statusKey(s: Pick<Shot, 'status' | 'queuedWhy'>): 'reading' | 'queued' | 'queuedCap' | 'queuedRate' | 'queuedConflict' | 'ready' | 'choose' | 'retake' | 'not_found' | 'stuck' | 'confirmed' {
  if (s.status !== 'queued') return s.status;
  return s.queuedWhy === 'cap' ? 'queuedCap' : s.queuedWhy === 'rate' ? 'queuedRate' : s.queuedWhy === 'conflict' ? 'queuedConflict' : 'queued';
}
