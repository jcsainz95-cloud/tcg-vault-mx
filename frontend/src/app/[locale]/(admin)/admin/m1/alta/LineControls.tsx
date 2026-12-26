'use client';

import { useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Minus, Plus, X } from 'lucide-react';
import { formatMoneyCents } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { AppLocale } from '@/i18n/routing';
import { CARD_LANGUAGES, type CardLanguage } from '@/types/contract';
import { canChoose, comboFor, costText, hasPatterns, isSuggested, MAX_COPIES, selOf, versionChoices, versionKey, type LineView, type VersionSel } from './lot';
import { useVersionLabels } from './use-labels';

/** Las acciones sobre UNA línea; las comparten el panel «Tu lote» (paso 1) y «Revisar» (paso 2). */
export interface LineActions {
  version: (id: string, v: VersionSel) => void;
  language: (id: string, l: CardLanguage) => void;
  qty: (id: string, delta: 1 | -1) => void;
  cost: (id: string, value: string) => void;
  gift: (id: string, gift: boolean) => void;
  remove: (id: string) => void;
  another: (id: string) => void;
  keepDuplicate: (id: string) => void;
}

const SELECT =
  'min-h-11 w-full min-w-0 border-b bg-transparent py-2 pr-1 text-sm text-text focus-visible:shadow-focus focus-visible:outline-none disabled:opacity-50';
const ICON_BTN =
  'flex h-11 w-11 shrink-0 items-center justify-center border border-border-strong text-text hover:bg-surface-2 focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';

export function Thumb({ src, name, className }: { src: string; name: string; className?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" aria-hidden loading="lazy" className={cn('aspect-[63/88] w-12 shrink-0 bg-surface-2 object-contain', className)} />
  ) : (
    <span aria-hidden className={cn('flex aspect-[63/88] w-12 shrink-0 items-center justify-center overflow-hidden border border-border bg-surface-2 p-1 text-center text-[10px] leading-tight text-muted', className)}>
      {name}
    </span>
  );
}

export function VersionControls({ view, actions, disabled }: { view: LineView; actions: LineActions; disabled: boolean }) {
  const t = useTranslations('admin.lot');
  const tv = useTranslations('version');
  const { versionName } = useVersionLabels();
  const { line, card } = view;
  if (view.loading) {
    return <span role="status" aria-label={t('loadingLine')} className="block h-11 w-full animate-pulse bg-surface-2 motion-reduce:animate-none" />;
  }
  const patterned = hasPatterns(card);
  const choices = versionChoices(card);
  const missing = line.versionState !== 'set' || !canChoose(view.combo);
  return (
    <div className="grid grid-cols-2 gap-2">
      <select
        aria-label={t('language')}
        className={cn(SELECT, 'border-border-strong')}
        value={line.language}
        disabled={disabled}
        onChange={(e) => actions.language(line.id, e.target.value as CardLanguage)}
      >
        {CARD_LANGUAGES.map((l) => {
          const c = line.version ? comboFor(card, line.version, l) : null;
          return (
            <option key={l} value={l} disabled={l !== line.language && line.version != null && !canChoose(c)}>
              {tv(`language.${l}`)}
            </option>
          );
        })}
      </select>
      <select
        aria-label={t('version')}
        aria-invalid={missing || undefined}
        className={cn(SELECT, missing ? 'border-2 border-accent px-1 text-accent' : 'border-border-strong')}
        value={line.versionState === 'set' && line.version ? versionKey(line.version) : ''}
        disabled={disabled}
        onChange={(e) => {
          const found = choices.find((c) => versionKey(selOf(c)) === e.target.value);
          if (found) actions.version(line.id, selOf(found));
        }}
      >
        {line.versionState !== 'set' && <option value="">{t('pickVersion')}</option>}
        {choices.map((c) => {
          const sel = selOf(c);
          return (
            <option key={versionKey(sel)} value={versionKey(sel)} disabled={!canChoose(comboFor(card, sel, line.language))}>
              {versionName(c, patterned)}
            </option>
          );
        })}
      </select>
    </div>
  );
}

export function Stepper({ view, actions, disabled }: { view: LineView; actions: LineActions; disabled: boolean }) {
  const t = useTranslations('admin.lot');
  const { line } = view;
  return (
    <div className="flex items-center gap-1">
      <button type="button" className={ICON_BTN} aria-label={t('removeCopy')} disabled={disabled} onClick={() => actions.qty(line.id, -1)}>
        <Minus size={16} aria-hidden />
      </button>
      <span className="min-w-8 text-center font-mono text-sm tabular-nums" data-testid="line-qty">
        {line.qty}
      </span>
      <button type="button" className={ICON_BTN} aria-label={t('addCopy')} disabled={disabled || line.qty >= MAX_COPIES} onClick={() => actions.qty(line.id, 1)}>
        <Plus size={16} aria-hidden />
      </button>
    </div>
  );
}

export function CostBox({ view, actions, disabled, contribution }: { view: LineView; actions: LineActions; disabled: boolean; contribution: boolean }) {
  const t = useTranslations('admin.lot');
  const tCost = useTranslations('admin.costCapture');
  const id = useId();
  const { line, pricing } = view;
  const missing = !contribution && !view.loading && view.cost == null;
  const value = line.gift ? '0' : costText(line, pricing.suggested);
  // §CONSOLAS-ANCLA: la nota acompaña al campo mientras nadie haya tecleado y no sea regalo.
  const noVerified = !contribution && !view.loading && !line.gift && !line.costTouched && pricing.noVerified;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div
        className={cn('flex min-h-11 items-center gap-1 border-b focus-within:shadow-focus', missing ? 'border-2 border-accent px-1' : 'border-border-strong')}
        title={contribution ? t('contributionCost') : undefined}
      >
        <span aria-hidden className="font-mono text-sm text-muted">
          MX$
        </span>
        <input
          aria-label={t('costPerPiece')}
          aria-invalid={missing || undefined}
          aria-describedby={noVerified ? `${id}-note ${id}-unverified` : `${id}-note`}
          inputMode="decimal"
          className="w-full min-w-0 bg-transparent font-mono text-sm text-text outline-none disabled:opacity-50"
          value={value}
          disabled={disabled || contribution || line.gift}
          onChange={(e) => actions.cost(line.id, e.target.value)}
        />
      </div>
      <p id={`${id}-note`} className={cn('font-mono text-[11px]', missing ? 'font-bold text-accent' : 'text-muted')}>
        {contribution ? t('contributionCost') : missing ? t('missing') : !view.loading && isSuggested(line, pricing.suggested) ? t('suggested') : ' '}
      </p>
      {noVerified && (
        <p id={`${id}-unverified`} className="text-xs leading-[1.5] text-text">
          {t('noVerifiedPrice')}
        </p>
      )}
      {!contribution && (
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-text">
          <input
            type="checkbox"
            checked={line.gift}
            disabled={disabled}
            onChange={(e) => actions.gift(line.id, e.target.checked)}
            className="h-4 w-4 shrink-0 cursor-pointer appearance-none border border-border-strong checked:border-text checked:bg-text focus-visible:shadow-focus"
          />
          {tCost('giftLabel')}
        </label>
      )}
    </div>
  );
}

export function RemoveButton({ view, actions, disabled }: { view: LineView; actions: LineActions; disabled: boolean }) {
  const t = useTranslations('admin.lot');
  return (
    <button type="button" className={cn(ICON_BTN, 'border-transparent')} aria-label={t('removeCard', { name: view.line.card.name })} disabled={disabled} onClick={() => actions.remove(view.line.id)}>
      <X size={18} aria-hidden />
    </button>
  );
}

export function Money({ cents }: { cents: number }) {
  const locale = useLocale() as AppLocale;
  return <span className="font-mono tabular-nums">{formatMoneyCents(cents, locale)}</span>;
}
