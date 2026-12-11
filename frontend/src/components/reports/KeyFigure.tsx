'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { cn } from '@/lib/cn';
import { fmtPct } from '@/lib/reports/comparison';
import type { ComparisonBasis } from '@/types/contract';
import type { FigureLabelKey } from '@/types/reports-a';
import { Spark } from './Spark';

/** Etiqueta en TEXTO (nunca solo color): `good` verde, `attention` bermellón, el resto neutra. El servidor decide cuál (§2). */
export function FigureLabel({ label }: { label?: FigureLabelKey }) {
  const t = useTranslations('admin.reports.figureLabel');
  if (!label) return null;
  const tone = label === 'good' || label === 'aboveGoal' ? 'border-success text-success' : label === 'attention' || label === 'belowMinMargin' || label === 'belowGoal' ? 'border-accent text-accent' : 'border-border-strong text-muted';
  return (
    <span data-testid="figure-label" data-label={label} className={cn('border px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-label', tone)}>
      {t(label)}
    </span>
  );
}

/**
 * Cifra clave del informe: rótulo, valor, ▲▼ + variación + «antes X», etiqueta en texto y mini-gráfica.
 * `deltaBps` `null`/`basis:'none'` ⇒ «—» (nunca 0 %). `unit:'pts'` para el margen (puntos, no %). Todo viene formateado del servidor.
 */
export function KeyFigure({
  id,
  label,
  value,
  deltaBps,
  unit = 'pct',
  before,
  basis,
  tag,
  spark,
  note,
  invertGood = false,
}: {
  id: string;
  label: string;
  value: string;
  deltaBps?: number | null;
  unit?: 'pct' | 'pts';
  before?: string;
  basis?: ComparisonBasis;
  tag?: FigureLabelKey;
  spark?: number[];
  note?: string;
  /** subir es malo (reembolsos, costo): la flecha no se pinta de «bien» */
  invertGood?: boolean;
}) {
  const t = useTranslations('admin.reports.board.delta');
  const locale = useLocale() as AppLocale;
  const has = deltaBps !== undefined;
  const none = basis === 'none' || deltaBps == null;
  const dir = !has || none ? null : deltaBps > 0 ? 'up' : deltaBps < 0 ? 'down' : 'same';
  const bad = dir != null && dir !== 'same' && (dir === 'down') !== invertGood;
  const pct = dir ? (fmtPct(Math.abs(deltaBps as number), locale, false) as string) : '';
  return (
    <div data-testid={`figure-${id}`} className="flex min-w-0 flex-col gap-1.5 break-words p-3 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1.5">
        <span className="eyebrow">{label}</span>
        <FigureLabel label={tag} />
      </div>
      <span className="tabular font-serif text-[22px] leading-tight sm:text-[28px] text-text" data-testid={`figure-${id}-value`}>
        {value}
      </span>
      {has && (
        <span className="font-mono text-xs text-muted" data-testid={`figure-${id}-delta`}>
          {dir ? (
            <>
              <span aria-hidden className={bad ? 'text-accent' : 'text-success'}>{dir === 'up' ? '▲' : dir === 'down' ? '▼' : '＝'} </span>
              <span className="sr-only">{t(dir)} </span>
              <span className={bad ? 'text-accent' : 'text-text'}>{dir === 'down' ? '−' : dir === 'up' ? '+' : ''}{unit === 'pts' ? `${pct.replace(/\s*%/, '')} ${t('pts')}` : pct}</span>
              {before && <span className="ml-1">{t('before', { value: before })}</span>}
            </>
          ) : (
            <>
              <span aria-hidden>—</span>
              <span className="sr-only">{basis === 'none' ? t('noBase') : t('noPrevious')}</span>
            </>
          )}
        </span>
      )}
      {note && <span className="text-xs text-muted">{note}</span>}
      {spark && <Spark values={spark} tone={bad ? 'attention' : 'ink'} />}
    </div>
  );
}

/** Rejilla de cifras: 2×2 en celular, 4 (o 5) en escritorio. */
export function FigureGrid({ children, cols = 4 }: { children: React.ReactNode; cols?: 4 | 5 }) {
  return (
    <div data-testid="figure-grid" className={cn('grid grid-cols-2 gap-px border border-border bg-border [&>*]:bg-surface', cols === 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>
      {children}
    </div>
  );
}
